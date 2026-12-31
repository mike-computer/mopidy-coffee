/**
 * The search popup: what it shows and does. A look gives it its icons and
 * drawings, and styles it under its own class.
 */
import { type RefObject, useEffect, useMemo, useRef } from "react";

import { queuedUris, useAddedText } from "../core/add";
import {
  clearRecent,
  countOf,
  folderFacts,
  groupsOf,
  type Kind,
  type Level,
  levelAt,
  noteOf,
  playlistFacts,
  refreshOutdated,
  retry,
  setDraft,
  setKind,
  setSource,
  type SourceState,
  stopSearch,
  useSearch,
} from "../core/search";
import {
  backInSearch,
  closeSearch,
  openInSearch,
  resetSearch,
  submitSearch,
  useSearchDepth,
} from "../core/search-page";
import { useTooltip } from "../core/shortcuts";
import { useAppState } from "../core/store";
import { Messages } from "./Messages";
import { MusicText } from "./MusicText";
import { SaveQueue } from "./SavePlaylist";
import { SearchDialog } from "./SearchDialog";
import { AddAll, FolderItem, List, type Look } from "./SearchRows";

export type { Look } from "./SearchRows";

export function SearchPopup({ look }: { look: Look }) {
  const depth = useSearchDepth();
  return depth > 0 ? <Popup look={look} depth={depth} /> : null;
}

function Popup({ look, depth }: { look: Look; depth: number }) {
  const level = useSearch((state) => levelAt(state, depth));
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const note = level && noteOf(level);
  const queued = useQueued();
  // Only while it is shown; see there.
  useEffect(() => {
    if (level?.outdated) refreshOutdated(level.id);
  }, [level?.id, level?.outdated]);
  return (
    <SearchDialog
      levelId={level?.id ?? 0}
      depth={depth}
      hasResults={Boolean(
        level && (level.arrived.length > 0 || level.status === "searching"),
      )}
      opened={level !== undefined && level.subject.kind !== "search"}
      field={field}
      list={list}
      className={`search-popup ${look.className}`}
    >
      <Head look={look} field={field} list={list} />
      {level && note && (
        <div className="search-bar">
          {isFiltered(level) && <KindFilter list={list} />}
          {level.subject.kind !== "search" && <Back look={look} />}
          <NoteLine level={level} note={note} />
          {isFiltered(level) && level.sources.length > 1 && (
            <SourceFilter sources={level.sources} list={list} />
          )}
        </div>
      )}
      <div
        ref={list}
        className="search-list"
        tabIndex={-1}
        role="region"
        aria-label="Results"
      >
        {level ? (
          <>
            <Opened look={look} level={level} />
            {level.subject.kind === "playlists" && (
              <SaveQueue level={level} list={list} />
            )}
            <Results look={look} level={level} queued={queued} />
          </>
        ) : (
          <StartPage look={look} list={list} />
        )}
      </div>
      {/* The plate of the page is inert behind the dialog. */}
      <div className="search-notice" data-layer>
        <Messages heir={list} />
      </div>
      <p role="status" className="sr-only">
        {note?.text}
      </p>
      <Added />
    </SearchDialog>
  );
}

/** On its own, so that an addition does not draw the whole list again. */
function Added() {
  return (
    <p role="status" className="sr-only">
      {useAddedText()}
    </p>
  );
}

/** Built once for all rows, which would each search the whole queue. */
function useQueued(): Set<string> {
  const queue = useAppState(({ player }) => player?.queue);
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const heard = useAppState(({ player }) => player?.playback.heard);
  const random = useAppState(({ player }) => player?.options.random);
  return useMemo(
    () => queuedUris(queue ?? [], { current, heard }, random ?? false),
    [queue, current, heard, random],
  );
}

/** The search for a text, and on to its results. */
function submit(text: string, list: RefObject<HTMLDivElement | null>): void {
  if (!text.trim()) return;
  submitSearch(text);
  // This also puts a phone's keyboard away.
  list.current?.focus({ preventScroll: true });
}

function Head({
  look: { icons },
  field,
  list,
}: {
  look: Look;
  field: RefObject<HTMLInputElement | null>;
  list: RefObject<HTMLDivElement | null>;
}) {
  const draft = useSearch(({ draft }) => draft);
  const tooltip = useTooltip();
  return (
    <form
      role="search"
      className="search-head"
      onSubmit={(event) => {
        event.preventDefault();
        submit(draft, list);
      }}
    >
      <div className="search-field">
        <input
          ref={field}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          maxLength={2000}
          aria-label="Song, artist, album or link"
          placeholder="Song, artist or album"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
        {draft && (
          <button
            type="button"
            className="search-tap"
            aria-label="Clear search"
            onClick={() => {
              resetSearch();
              field.current?.focus();
            }}
          >
            <icons.clear />
          </button>
        )}
        <button
          type="submit"
          className="search-tap search-submit"
          aria-label="Search"
        >
          <icons.search />
        </button>
      </div>
      <button
        type="button"
        className="search-close"
        aria-label="Close search"
        title={tooltip("close", "Close search")}
        onClick={closeSearch}
      >
        Close
      </button>
    </form>
  );
}

const kinds: [Kind, string][] = [
  ["all", "All"],
  ["tracks", "Songs"],
  ["artists", "Artists"],
  ["albums", "Albums"],
];

/** A link has one source and few results. */
const isFiltered = ({ subject, link }: Level) =>
  subject.kind === "search" && !link;

type ListRef = RefObject<HTMLDivElement | null>;

/** Another list is read from its start. */
function toTheTop(list: ListRef): void {
  list.current?.scrollTo({ top: 0, behavior: "instant" });
}

function KindFilter({ list }: { list: ListRef }) {
  const kind = useSearch(({ kind }) => kind);
  const tooltip = useTooltip();
  return (
    <div role="group" aria-label="Show" className="search-kinds">
      {kinds.map(([id, name], nth) => (
        <button
          key={id}
          type="button"
          className="search-filter"
          data-kind={id}
          title={tooltip("filter", name, nth)}
          aria-pressed={kind === id}
          onClick={() => {
            if (id !== kind) toTheTop(list);
            setKind(id);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function stateOf(source: SourceState): string {
  switch (source.status) {
    case "searching":
      return "searching";
    case "done": {
      const count = countOf(source);
      return count ? `${String(count)} found` : "nothing";
    }
    case "failed":
      return "failed";
    case "timed_out":
      return "too slow";
    case "stopped":
      return "stopped";
  }
}

/** The system's own list: a phone shows it large, however many there are. */
function SourceFilter({
  sources,
  list,
}: {
  sources: SourceState[];
  list: ListRef;
}) {
  const wanted = useSearch(({ source }) => source);
  return (
    <span className="search-source">
      <select
        aria-label="Show results from"
        value={wanted ?? ""}
        onChange={({ target }) => {
          toTheTop(list);
          setSource(target.value || null);
        }}
      >
        <option value="">All sources</option>
        {sources.map((source) => (
          <option key={source.id} value={source.id}>
            {`${source.name}: ${stateOf(source)}`}
          </option>
        ))}
      </select>
    </span>
  );
}

function Back({ look: { icons } }: { look: Look }) {
  const tooltip = useTooltip();
  return (
    <button
      type="button"
      className="search-back"
      title={tooltip("close", "Back")}
      onClick={backInSearch}
    >
      <icons.back />
      Back
    </button>
  );
}

/** The head of what was opened, and of a link to several songs. */
function Opened({ look, level }: { look: Look; level: Level }) {
  const { subject } = level;
  if (subject.kind === "search") {
    const songs = level.sources.reduce(
      (total, source) => total + source.tracks.length,
      0,
    );
    if (!level.link || songs < 2) return null;
    return (
      <div className="search-opened">
        <AddAll
          key={subject.text}
          look={look}
          uri={subject.text}
          title="this link"
        />
      </div>
    );
  }
  return (
    <div className="search-opened">
      {subject.kind === "browse" || subject.kind === "playlists" ? (
        <h2 className="search-name">
          <MusicText
            text={subject.kind === "browse" ? "Folders" : "Playlists"}
          />
        </h2>
      ) : subject.kind === "folder" ? (
        <FolderHead look={look} level={level} folder={subject} />
      ) : subject.kind === "playlist" ? (
        <PlaylistHead look={look} level={level} playlist={subject} />
      ) : (
        <ItemHead look={look} item={subject} />
      )}
    </div>
  );
}

function ItemHead({
  look,
  item,
}: {
  look: Look;
  item: Extract<Level["subject"], { kind: "artist" | "album" }>;
}) {
  return (
    <>
      <div className="search-subject">
        <look.Cover
          entry={{ album: item.name, uri: item.uri ?? "" }}
          size="tile"
        />
        <div>
          <h2 className="search-name">
            <MusicText text={item.name} />
          </h2>
          <p className="search-kind">
            {item.kind === "artist" ? (
              "Artist"
            ) : (
              <MusicText
                text={
                  item.artists.length
                    ? `Album by ${item.artists.join(", ")}`
                    : "Album"
                }
              />
            )}
          </p>
        </div>
      </div>
      {item.kind === "album" && (
        <AddAll key={item.uri} look={look} uri={item.uri} title={item.name} />
      )}
    </>
  );
}

function PlaylistHead({
  look,
  level,
  playlist,
}: {
  look: Look;
  level: Level;
  playlist: Extract<Level["subject"], { kind: "playlist" }>;
}) {
  const { line, adds } = playlistFacts(level);
  return (
    <>
      <div className="search-subject">
        <look.Cover
          entry={{ album: playlist.name, uri: playlist.uri }}
          size="tile"
        />
        <div>
          <h2 className="search-name">
            <MusicText text={playlist.name} />
          </h2>
          <p className="search-kind">{line}</p>
        </div>
      </div>
      {adds && (
        <AddAll
          key={playlist.uri}
          look={look}
          uri={playlist.uri}
          title={`${playlist.name}, ${adds}`}
          list="playlist"
        />
      )}
    </>
  );
}

function FolderHead({
  look,
  level,
  folder,
}: {
  look: Look;
  level: Level;
  folder: Extract<Level["subject"], { kind: "folder" }>;
}) {
  const { line, adds } = folderFacts(level);
  return (
    <>
      <h2 className="search-name">
        <MusicText text={folder.name} />
      </h2>
      <p className="search-kind">{line}</p>
      {adds && (
        <AddAll
          key={folder.uri}
          look={look}
          uri={folder.uri}
          title={`${folder.name}, ${adds}`}
          list="folder"
        />
      )}
    </>
  );
}

function NoteLine({
  level,
  note,
}: {
  level: Level;
  note: ReturnType<typeof noteOf>;
}) {
  return (
    <div className="search-note">
      <p>
        <MusicText text={note.text} lines={2} className="leading-4.5" />
      </p>
      {note.action && (
        <button
          type="button"
          className="search-action"
          onClick={() => {
            if (note.action === "stop") stopSearch(level.id);
            else retry(level.id);
          }}
        >
          {note.action === "stop" ? "Stop" : "Try again"}
        </button>
      )}
    </div>
  );
}

function StartPage({
  look,
  list,
}: {
  look: Look;
  list: RefObject<HTMLDivElement | null>;
}) {
  const recent = useSearch(({ recent }) => recent);
  return (
    <>
      {/* First, where a phone's keyboard does not cover it. */}
      <BrowseRow look={look} />
      {recent.length === 0 ? (
        <p className="search-empty">
          Search all your music sources at once, or paste a link to a song,
          album or playlist.
        </p>
      ) : (
        <Recent recent={recent} list={list} />
      )}
    </>
  );
}

function Recent({
  recent,
  list,
}: {
  recent: string[];
  list: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="search-recent">
      <div className="search-heading">
        <h2>Recent searches</h2>
        <button type="button" className="search-action" onClick={clearRecent}>
          Clear
        </button>
      </div>
      <ul role="list">
        {recent.map((text) => (
          <li key={text} data-pick tabIndex={-1}>
            <button
              type="button"
              data-enter
              onClick={() => {
                submit(text, list);
              }}
            >
              <MusicText text={text} lines={1} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Results({
  look,
  level,
  queued,
}: {
  look: Look;
  level: Level;
  queued: Set<string>;
}) {
  const kind = useSearch(({ kind }) => kind);
  const wanted = useSearch(({ source }) => source);
  if (level.subject.kind === "browse") {
    return <SourceList look={look} level={level} />;
  }
  const groups = groupsOf(level, { kind, source: wanted });
  const sources = [...new Set(groups.map(({ source }) => source.id))];
  return (
    <>
      {groups.length === 0 && <Missing level={level} />}
      {sources.map((id) => {
        const own = groups.filter(({ source }) => source.id === id);
        const columns = [
          ["search-folders", own.filter(({ type }) => type === "folders")],
          ["search-songs", own.filter(({ type }) => type === "tracks")],
          [
            "search-others",
            own.filter(({ type }) => type === "artists" || type === "albums"),
          ],
        ] as const;
        return (
          <div key={id} className="search-block">
            {columns.map(
              ([name, column]) =>
                column.length > 0 && (
                  <div key={name} className={name}>
                    {column.map((group) => (
                      <List
                        key={group.type}
                        look={look}
                        level={level}
                        group={group}
                        queued={queued}
                      />
                    ))}
                  </div>
                ),
            )}
          </div>
        );
      })}
      {/* Below grey rows while more can come, so it never moves under a finger. */}
      {level.status === "searching" ? (
        <Placeholders />
      ) : (
        level.subject.kind === "search" && <BrowseRow look={look} />
      )}
    </>
  );
}

function SourceList({ look, level }: { look: Look; level: Level }) {
  if (level.status === "searching") return <Placeholders />;
  const rows = level.sources.flatMap((source) =>
    source.folders.map((row) => ({ source: source.id, ...row })),
  );
  if (rows.length === 0) return null;
  return (
    <ul role="list">
      {rows.map(({ source, uri, name }) => (
        <FolderItem
          key={source}
          look={look}
          name={name}
          onOpen={() => {
            openInSearch({ kind: "folder", source, uri, name });
          }}
        />
      ))}
    </ul>
  );
}

/** The ways to the folders and the playlists, as rows of their own. */
function BrowseRow({ look }: { look: Look }) {
  return (
    <ul role="list">
      <FolderItem
        look={look}
        name="Browse folders"
        onOpen={() => {
          openInSearch({ kind: "browse" });
        }}
      />
      <FolderItem
        look={look}
        icon={look.icons.playlist}
        name="Playlists"
        onOpen={() => {
          openInSearch({ kind: "playlists" });
        }}
      />
    </ul>
  );
}

/** Why a filter shows nothing, once its sources have all answered. */
function Missing({ level }: { level: Level }) {
  const kind = useSearch(({ kind }) => kind);
  const wanted = useSearch(({ source }) => source);
  if (level.subject.kind !== "search" || level.link) return null;
  const through = level.sources.filter(
    ({ id }) => wanted === null || wanted === id,
  );
  const explained =
    level.sources.some((source) => countOf(source) > 0) &&
    through.every(({ status }) => status === "done");
  if (!explained) return null;
  return (
    <p className="search-empty">
      {kind === "all"
        ? "Nothing here."
        : `No ${kind === "tracks" ? "songs" : kind} here.`}
    </p>
  );
}

/** Grey rows where results will come. */
function Placeholders() {
  return (
    <div className="search-waiting" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}
