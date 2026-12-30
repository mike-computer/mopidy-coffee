/**
 * The search of this page: what was asked, what the sources answered and what
 * is opened. It lasts as long as the page, whether or not it is shown.
 */
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import {
  type AlbumRow,
  type Answer,
  type ArtistRow,
  askSources,
  type Ended,
  type TrackRow,
} from "../api/search";
import { readRecent, writeRecent } from "./recent";

export type { AlbumRow, ArtistRow, TrackRow } from "../api/search";

const MOST_RECENT = 8;

export type Kind = "all" | "tracks" | "artists" | "albums";

export type Subject =
  | { kind: "search"; text: string }
  | { kind: "artist"; source: string; uri: string | null; name: string }
  | {
      kind: "album";
      source: string;
      uri: string;
      name: string;
      artists: string[];
    };

export type SourceState = {
  id: string;
  name: string;
  status: "searching" | "done" | "failed" | "timed_out" | "stopped";
  tracks: TrackRow[];
  artists: ArtistRow[];
  albums: AlbumRow[];
};

/** One list on the screen: the search, or an opened artist or album. */
export type Level = {
  /** Never reused, so that late answers go nowhere. */
  id: number;
  subject: Subject;
  /** The last three are only for a level without any source. */
  status: "searching" | "done" | "stopped" | "lost" | "invalid";
  link: boolean;
  sources: SourceState[];
  /** Source IDs in the order of their answers: the order of the blocks. */
  arrived: string[];
  /** Lists shown whole, and unfolded rows. */
  unfolded: string[];
};

type SearchState = {
  /** What is in the field. */
  draft: string;
  /** The search first, then what was opened from it. */
  levels: Level[];
  kind: Kind;
  source: string | null;
  recent: string[];
};

const initial = {
  draft: "",
  levels: [],
  kind: "all",
  source: null,
} satisfies Omit<SearchState, "recent">;

export const searchStore = createStore<SearchState>(() => ({
  ...initial,
  recent: readRecent(),
}));

export function useSearch<T>(selector: (state: SearchState) => T): T {
  return useStore(searchStore, selector);
}

// Not `randomUUID`: it does not exist on a page served over plain HTTP.
const session = Math.random().toString(36).slice(2);
/** The running request of each level. */
const running = new Map<number, () => void>();
let lastId = 0;

export function setDraft(draft: string): void {
  searchStore.setState({ draft });
}

export function setKind(kind: Kind): void {
  searchStore.setState({ kind });
}

export function setSource(source: string | null): void {
  searchStore.setState({ source });
}

export function toggleUnfolded(id: number, key: string): void {
  patch(id, ({ unfolded }) => ({
    unfolded: unfolded.includes(key)
      ? unfolded.filter((other) => other !== key)
      : [...unfolded, key],
  }));
}

export function search(input: string): void {
  const text = input.trim();
  if (!text) return;
  const first = searchStore.getState().levels[0];
  if (
    first?.subject.kind === "search" &&
    first.subject.text === text &&
    first.status === "searching"
  ) {
    keepLevels(1);
    searchStore.setState({ draft: text });
    return;
  }
  keepLevels(0);
  const level = newLevel({ kind: "search", text });
  searchStore.setState({ draft: text, levels: [level], source: null });
  ask(level.id);
}

/** Show an artist or album above the level at `depth`. */
export function openSubject(subject: Subject, depth: number): void {
  keepLevels(depth);
  const level = newLevel(subject);
  searchStore.setState(({ levels }) => ({ levels: [...levels, level] }));
  ask(level.id);
}

/** Ask again the sources of a level that have not answered. */
export function retry(id: number): void {
  const level = find(id);
  if (!level || running.has(id)) return;
  const missing = level.sources
    .filter(({ status }) => status !== "done")
    .map((source) => source.id);
  patch(id, ({ sources, arrived }) => ({
    status: "searching",
    sources: sources.map((source) =>
      missing.includes(source.id) ? { ...source, status: "searching" } : source,
    ),
    // Without rows there is no block to keep the place of.
    arrived: arrived.filter(
      (other) => !missing.includes(other) || hasRows(sources, other),
    ),
  }));
  // Without any source, or for an opened item, the whole request again.
  ask(id, level.subject.kind === "search" ? missing : []);
}

export function stopSearch(id: number): void {
  drop(id);
  patch(id, ({ sources }) => ({
    status: sources.length > 0 ? "done" : "stopped",
    sources: sources.map((source) =>
      source.status === "searching" ? { ...source, status: "stopped" } : source,
    ),
  }));
}

/** Forget text, results and filters. */
export function clearSearch(): void {
  keepLevels(0);
  searchStore.setState(initial);
}

export function clearRecent(): void {
  writeRecent([]);
  searchStore.setState({ recent: [] });
}

export type Group = {
  source: { id: string; name: string };
  /** How many the source found, of which `rows` are shown. */
  total: number;
  /** Names the list in `unfolded`. */
  key: string;
  /** Whether it can be cut and shown whole. */
  foldable: boolean;
} & (
  | { type: "tracks"; rows: TrackRow[] }
  | { type: "artists"; rows: ArtistRow[] }
  | { type: "albums"; rows: AlbumRow[] }
);

const SHOWN = { tracks: 5, artists: 3, albums: 3 };
const TYPES = ["tracks", "artists", "albums"] as const;

export type Filters = { kind: Kind; source: string | null };

/** The lists to show: one block per source, in the order of the answers. */
export function groupsOf(level: Level, filters: Filters): Group[] {
  // An opened item or a link is what somebody asked for, so all of it.
  const whole = level.subject.kind !== "search" || level.link;
  const { kind, source: wanted } = whole
    ? { kind: "all", source: null }
    : filters;
  return level.arrived.flatMap((id) => {
    const source = level.sources.find((other) => other.id === id);
    if (!source || (wanted !== null && wanted !== id)) return [];
    return TYPES.flatMap((type) => {
      const all = source[type];
      if (all.length === 0 || (kind !== "all" && kind !== type)) return [];
      const key = `list:${id}:${type}`;
      const foldable = !whole && kind === "all" && all.length > SHOWN[type];
      const cut = foldable && !level.unfolded.includes(key);
      return {
        source: { id, name: source.name },
        total: all.length,
        key,
        foldable,
        type,
        rows: cut ? all.slice(0, SHOWN[type]) : all,
      } as Group;
    });
  });
}

export type Note = { text: string; action: "retry" | "stop" | null };

const names = new Intl.ListFormat("en-GB");

/** The one line about the state of a level, with what can be done about it. */
export function noteOf({ status, sources, subject, link }: Level): Note {
  const note = (text: string, action: Note["action"] = null): Note => ({
    text,
    action,
  });
  const named = (...statuses: SourceState["status"][]) =>
    names.format(
      sources
        .filter((source) => statuses.includes(source.status))
        .map(({ name }) => name),
    );
  if (status === "invalid") {
    return note("There is nothing to search for in this text.");
  }
  if (status === "lost") {
    return note("No connection to Mopidy Coffee.", "retry");
  }
  if (status === "stopped") return note("Stopped.", "retry");
  if (status === "searching") {
    const waiting = named("searching");
    return note(waiting ? `Searching ${waiting}…` : "Searching…", "stop");
  }
  const failed = named("failed", "timed_out");
  if (failed) return note(`${failed} did not answer.`, "retry");
  const stopped = named("stopped");
  if (stopped) return note(`Stopped before ${stopped} answered.`, "retry");

  const tracks = sum(sources, (source) => source.tracks.length);
  const others = sum(
    sources,
    (source) => source.artists.length + source.albums.length,
  );
  if (tracks + others > 0) {
    const songs = (subject.kind === "album" || link) && tracks > 0;
    const count = songs ? tracks : tracks + others;
    const word = songs ? "song" : "result";
    return note(`${String(count)} ${word}${count === 1 ? "" : "s"}`);
  }
  if (subject.kind !== "search") return note("Nothing is listed here.");
  return note(link ? "Nothing was found at this link." : "Nothing was found.");
}

const sum = <T>(items: T[], count: (item: T) => number) =>
  items.reduce((total, item) => total + count(item), 0);

const hasRows = (sources: SourceState[], id: string) =>
  sources.some(
    (source) =>
      source.id === id &&
      source.tracks.length + source.artists.length + source.albums.length > 0,
  );

function newLevel(subject: Subject): Level {
  return {
    id: ++lastId,
    subject,
    status: "searching",
    link: false,
    sources: [],
    arrived: [],
    unfolded: [],
  };
}

const find = (id: number) =>
  searchStore.getState().levels.find((level) => level.id === id);

/** Change a level, if it is still there. */
function patch(id: number, change: (level: Level) => Partial<Level>): void {
  searchStore.setState(({ levels }) => ({
    levels: levels.map((level) =>
      level.id === id ? { ...level, ...change(level) } : level,
    ),
  }));
}

/** Withdraw the request of a level. What it still brings changes nothing. */
function drop(id: number): void {
  running.get(id)?.();
  running.delete(id);
}

/** Drop the levels from `depth` on, and what they asked for. */
function keepLevels(depth: number): void {
  const { levels } = searchStore.getState();
  for (const level of levels.slice(depth)) drop(level.id);
  // A search that stays may be running below an opened item.
  searchStore.setState({ levels: levels.slice(0, depth) });
}

function ask(id: number, sources: string[] = []): void {
  const level = find(id);
  if (!level) return;
  const { subject } = level;
  // The first line of a retry says nothing new.
  const known = level.sources.length > 0;
  const body = {
    session,
    ...(subject.kind === "search"
      ? { text: subject.text, ...(sources.length > 0 && { sources }) }
      : openBody(subject)),
  };
  const path = subject.kind === "search" ? "search" : "open";
  const request = askSources(path, body, (answer) => {
    if (running.get(id) !== request.stop) return;
    if (answer.type === "start" && known) return;
    take(id, answer);
  });
  running.set(id, request.stop);
  void request.ended.then((ended) => {
    if (running.get(id) !== request.stop) return;
    running.delete(id);
    finish(id, ended);
  });
}

function openBody(subject: Exclude<Subject, { kind: "search" }>) {
  const { source, uri, name } = subject;
  if (subject.kind === "album") return { source, type: "album", uri };
  return { source, type: "artist", name, ...(uri !== null && { uri }) };
}

function take(id: number, answer: Answer): void {
  if (answer.type === "start") {
    patch(id, () => ({
      link: answer.link,
      sources: answer.sources
        .filter(({ status }) => status !== "not_supported")
        .map((source) => ({
          id: source.id,
          name: source.name,
          status: "searching",
          tracks: [],
          artists: [],
          albums: [],
        })),
    }));
    const subject = find(id)?.subject;
    // Only now, so that a text that is rejected is not kept.
    if (subject?.kind === "search") remember(subject.text);
    return;
  }
  const { id: sourceId, status, tracks, artists, albums } = answer;
  patch(id, ({ sources, arrived }) => ({
    sources: sources.map((source) =>
      source.id === sourceId
        ? { ...source, status, tracks, artists, albums }
        : source,
    ),
    arrived: arrived.includes(sourceId) ? arrived : [...arrived, sourceId],
  }));
}

function finish(id: number, ended: Ended): void {
  patch(id, ({ sources }) => ({
    status:
      sources.length > 0 || ended === "complete"
        ? "done"
        : ended === "invalid"
          ? "invalid"
          : "lost",
    // Those still searching will not answer any more.
    sources: sources.map((source) =>
      source.status === "searching" ? { ...source, status: "failed" } : source,
    ),
  }));
}

function remember(text: string): void {
  const same = (other: string) =>
    other.toLocaleLowerCase() === text.toLocaleLowerCase();
  const { recent } = searchStore.getState();
  const next = [text, ...recent.filter((other) => !same(other))].slice(
    0,
    MOST_RECENT,
  );
  writeRecent(next);
  searchStore.setState({ recent: next });
}
