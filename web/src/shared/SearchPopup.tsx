/**
 * The search popup: what it shows and does. A look gives it its icons and
 * drawings, and styles it under its own class.
 */
import {
  type ComponentType,
  type CSSProperties,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

import {
  type ListKind,
  type Place,
  queuedUris,
  useAdd,
  useAddedText,
} from "../core/add";
import { useCommand } from "../core/commands";
import { SAVE, saveQueue } from "../core/playlists";
import {
  type AlbumRow,
  type ArtistRow,
  clearRecent,
  countOf,
  type Group,
  groupsOf,
  type Kind,
  type Level,
  levelAt,
  noteOf,
  outdate,
  refreshOutdated,
  retry,
  setDraft,
  setKind,
  setSource,
  type SourceState,
  stopSearch,
  toggleUnfolded,
  type TrackRow,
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
import { formatTime } from "../core/position";
import { type ShortcutId, useTooltip } from "../core/shortcuts";
import { type Entry, useAppState } from "../core/store";
import { Messages } from "./Messages";
import { artistsText } from "./music";
import { MusicText } from "./MusicText";
import { SearchDialog } from "./SearchDialog";
import { AlbumLink, ArtistLinks } from "./SongLinks";

export type Look = {
  /** The look's class, under which it styles the popup. */
  className: string;
  icons: Record<
    | "search"
    | "clear"
    | "close"
    | "back"
    | "open"
    | "folder"
    | "playlist"
    | Place
    | "done",
    ComponentType
  >;
  Cover: ComponentType<{
    entry: Pick<Entry, "album" | "uri">;
    size: "row";
  }>;
  /** Short words for the buttons of a row; without them, their names. */
  words?: Record<Place, string>;
  /** The source of a song. */
  Badge?: ComponentType<{ uri: string }>;
  /** The colour of a source, for its filter. */
  sourceColour?: (id: string) => string;
};

export function SearchPopup({ look }: { look: Look }) {
  const depth = useSearchDepth();
  return depth > 0 ? <Popup look={look} depth={depth} /> : null;
}

function Popup({ look, depth }: { look: Look; depth: number }) {
  const level = useSearch((state) => levelAt(state, depth));
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const note = level && noteOf(level);
  const added = useAddedText();
  const queued = useQueued();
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
      {level?.subject.kind === "search" && !level.link && (
        <Filters look={look} level={level} list={list} />
      )}
      {level && note && <NoteLine level={level} note={note} />}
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
      <p role="status" className="sr-only">
        {added}
      </p>
    </SearchDialog>
  );
}

/** Built once for all rows, which would each search the whole queue. */
function useQueued(): Set<string> {
  const queue = useAppState(({ player }) => player?.queue);
  const current = useAppState(({ player }) => player?.playback.current);
  const random = useAppState(({ player }) => player?.options.random);
  return useMemo(
    () => queuedUris(queue ?? [], current ?? null, random ?? false),
    [queue, current, random],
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
        <button type="submit" className="search-tap" aria-label="Search">
          <icons.search />
        </button>
      </div>
      <button
        type="button"
        className="search-tap search-close"
        aria-label="Close search"
        title={tooltip("close", "Close search")}
        onClick={closeSearch}
      >
        <icons.close />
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

function Filters({
  look,
  level,
  list,
}: {
  look: Look;
  level: Level;
  list: RefObject<HTMLDivElement | null>;
}) {
  const kind = useSearch(({ kind }) => kind);
  const wanted = useSearch(({ source }) => source);
  const tooltip = useTooltip();
  // Another list is read from its start.
  const toTheTop = () => {
    list.current?.scrollTo({ top: 0, behavior: "instant" });
  };
  const chooseSource = (id: string | null) => {
    if (id !== wanted) toTheTop();
    setSource(id);
  };
  return (
    // At a low height the two groups are one row that scrolls sideways.
    <div className="search-filters" data-scrolls-sideways>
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
              if (id !== kind) toTheTop();
              setKind(id);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {level.sources.length > 1 && (
        <div
          role="group"
          aria-label="Show results from"
          className="search-sources"
        >
          <button
            type="button"
            className="search-filter"
            aria-pressed={wanted === null}
            onClick={() => {
              chooseSource(null);
            }}
          >
            All sources
          </button>
          {level.sources.map((source) => (
            <SourceFilter
              key={source.id}
              source={source}
              colour={look.sourceColour?.(source.id)}
              pressed={wanted === source.id}
              onChoose={() => {
                chooseSource(source.id);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function stateOf(source: SourceState): string {
  switch (source.status) {
    case "searching":
      return "Searching";
    case "done": {
      const count = countOf(source);
      return count ? `${String(count)} found` : "Nothing";
    }
    case "failed":
      return "Failed";
    case "timed_out":
      return "Too slow";
    case "stopped":
      return "Stopped";
  }
}

function SourceFilter({
  source,
  colour,
  pressed,
  onChoose,
}: {
  source: SourceState;
  colour: string | undefined;
  pressed: boolean;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      className="search-filter search-source"
      aria-pressed={pressed}
      // The look draws its lower edge in it.
      style={{ "--c": colour } as CSSProperties}
      onClick={onChoose}
    >
      <MusicText text={source.name} lines={1} />
      <span className="search-state">{stateOf(source)}</span>
    </button>
  );
}

/** The head of what was opened, and of a link to several songs. */
function Opened({ look, level }: { look: Look; level: Level }) {
  const { subject } = level;
  const tooltip = useTooltip();
  if (subject.kind === "search") {
    const songs = level.sources.reduce(
      (total, source) => total + source.tracks.length,
      0,
    );
    if (!level.link || songs < 2) return null;
    return (
      <div className="search-opened">
        <AddAll look={look} uri={subject.text} title="this link" />
      </div>
    );
  }
  return (
    <div className="search-opened">
      <button
        type="button"
        className="search-back"
        title={tooltip("close", "Back")}
        onClick={backInSearch}
      >
        <look.icons.back />
        Back
      </button>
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
          size="row"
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
        <AddAll look={look} uri={item.uri} title={item.name} />
      )}
    </>
  );
}

/** As many as the server lists and adds of a playlist. */
const PLAYLIST_SONGS = 500;

/** What the line of a playlist says, and what its buttons take, if anything. */
function playlistFacts({ sources }: Level): {
  line: string;
  adds: string | null;
} {
  const songs = sources.reduce(
    (total, source) => total + source.tracks.length,
    0,
  );
  // A single song has buttons of its own.
  if (songs === 0) return { line: "Playlist", adds: null };
  if (songs === 1) return { line: "Playlist · 1 song", adds: null };
  if (sources.some(({ more }) => more)) {
    const first = `first ${String(PLAYLIST_SONGS)} songs`;
    return { line: `Playlist · adds its ${first}`, adds: `its ${first}` };
  }
  const all = `${String(songs)} songs`;
  return { line: `Playlist · ${all}`, adds: all };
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
          size="row"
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
          look={look}
          uri={playlist.uri}
          title={`${playlist.name}, ${adds}`}
          list="playlist"
        />
      )}
    </>
  );
}

/** As many as the server looks up and adds together. */
const FOLDER_SONGS = 100;

/** What the line of a folder says, and what its buttons take, if anything. */
function factsOf({ sources }: Level): { line: string; adds: string | null } {
  let songs = 0;
  let others = 0;
  for (const source of sources) {
    songs += source.tracks.length;
    others += countOf(source) - source.tracks.length;
  }
  const nothing = (line: string) => ({ line, adds: null });
  if (songs === 0) return nothing("Folder");
  if (songs > FOLDER_SONGS || sources.some(({ more }) => more)) {
    return nothing("Folder · too many songs to add at once");
  }
  // A single song has buttons of its own.
  if (songs === 1) return nothing("Folder · 1 song");
  const all = `${String(songs)} songs`;
  if (others === 0) return { line: `Folder · ${all}`, adds: all };
  return {
    line: `Folder · adds its ${all}, not its folders`,
    adds: `its ${all}, not its folders`,
  };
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
  const { line, adds } = factsOf(level);
  return (
    <>
      <h2 className="search-name">
        <MusicText text={folder.name} />
      </h2>
      <p className="search-kind">{line}</p>
      {adds && (
        <AddAll
          look={look}
          uri={folder.uri}
          title={`${folder.name}, ${adds}`}
          list="folder"
        />
      )}
    </>
  );
}

const places: Place[] = ["now", "next", "end"];
const names: Record<Place, string> = {
  now: "Play now",
  next: "Play next",
  end: "Add to end",
};

const keysOf: Record<Place, ShortcutId> = {
  now: "addNow",
  next: "addNext",
  end: "addEnd",
};

function AddAll(props: {
  look: Look;
  uri: string;
  title: string;
  list?: ListKind;
}) {
  return (
    <div className="search-acts">
      {places.map((place) => (
        <AddButton key={place} {...props} place={place} word={names[place]} />
      ))}
    </div>
  );
}

function AddButton({
  look: { icons },
  place,
  uri,
  title,
  word,
  list,
  keyed = false,
}: {
  look: Look;
  place: Place;
  uri: string;
  title: string;
  word: string;
  list?: ListKind | undefined;
  /** A button of a result, which a shortcut stands for. */
  keyed?: boolean;
}) {
  const { pending, added, disabled, onPress } = useAdd(uri, title, place, list);
  const tooltip = useTooltip();
  const Icon = added ? icons.done : icons[place];
  return (
    <button
      type="button"
      className="search-add"
      data-place={place}
      aria-label={`${names[place]}: ${title}`}
      title={keyed ? tooltip(keysOf[place], names[place]) : undefined}
      aria-busy={pending || undefined}
      // Not `disabled`: it keeps the focus when random mode is switched on.
      aria-disabled={disabled || undefined}
      onClick={onPress}
    >
      <Icon />
      <span className="search-word">{word}</span>
    </button>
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
        <MusicText text={note.text} lines={2} />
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

/** The form that keeps the queue as a playlist, above the list of them. */
function SaveQueue({
  level,
  list,
}: {
  level: Level;
  list: RefObject<HTMLDivElement | null>;
}) {
  const [name, setName] = useState("");
  const [taken, setTaken] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const empty = useAppState(({ player }) => !player?.queue.length);
  const pending = useCommand(SAVE)?.status === "pending";
  // Also of a save that was answered while something else was shown.
  useEffect(() => {
    refreshOutdated(level.id);
  }, [level.id, level.outdated]);

  const save = async () => {
    if (empty || pending) return;
    if (!name.trim()) {
      field.current?.focus();
      return;
    }
    const result = await saveQueue(name);
    // Not if the user has gone on meanwhile.
    const here = form.current?.contains(document.activeElement);
    if (result === "taken") {
      setTaken(true); // Until the next letter.
      if (here) {
        field.current?.focus();
        field.current?.select();
      }
      return;
    }
    if (result === "done") {
      setName("");
      outdate(level.id);
    }
    // A phone's keyboard would cover the message.
    if (here) list.current?.focus({ preventScroll: true });
  };

  // Here, not at the bottom, where a phone's keyboard covers it.
  const line = empty
    ? "The queue is empty: nothing to save."
    : taken
      ? "This name is taken. Choose another."
      : "Save the queue as a playlist";
  return (
    <form
      ref={form}
      className="search-save"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p role="status">{line}</p>
      <div className="search-save-row">
        <div className="search-field">
          <input
            ref={field}
            type="text"
            maxLength={60}
            enterKeyHint="done"
            // Or a browser may offer the user's own name, and take Down and Esc.
            autoComplete="off"
            aria-label="Name of the new playlist"
            placeholder="Name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setTaken(false);
            }}
          />
        </div>
        <button
          type="submit"
          className="search-add"
          data-place="end"
          aria-busy={pending || undefined}
          aria-disabled={empty || undefined}
        >
          Save
        </button>
      </div>
    </form>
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

function FolderItem({
  look: { icons },
  icon: Icon = icons.folder,
  name,
  onOpen,
}: {
  look: Look;
  /** Where it is not a folder. */
  icon?: ComponentType;
  name: string;
  onOpen: () => void;
}) {
  return (
    <li className="search-item" data-pick tabIndex={-1}>
      <button type="button" data-enter onClick={onOpen}>
        <span className="search-folder">
          <Icon />
        </span>
        <span className="search-text">
          <MusicText
            text={name}
            lines={2}
            className="search-title leading-[22px]"
          />
        </span>
        <icons.open />
      </button>
    </li>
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

const headings = {
  folders: "Folders",
  tracks: "Songs",
  artists: "Artists",
  albums: "Albums",
};

function List({
  look,
  level,
  group,
  queued,
}: {
  look: Look;
  level: Level;
  group: Group;
  queued: Set<string>;
}) {
  const { source } = group;
  const { kind } = level.subject;
  // They are listed like albums.
  const word = kind === "playlists" ? "Playlists" : headings[group.type];
  const heading = useRef<HTMLHeadingElement>(null);
  const shownWhole = level.unfolded.includes(group.key);
  return (
    <section>
      <h2 ref={heading} className="search-heading">
        {/* One string: in three text nodes, axe cannot judge the contrast. */}
        <MusicText text={`${word} · ${source.name}`} lines={1} />
      </h2>
      <ul role="list">
        {group.type === "folders" &&
          group.rows.map((row) => (
            <FolderItem
              key={row.uri}
              look={look}
              name={row.name}
              onOpen={() => {
                openInSearch({ kind: "folder", source: source.id, ...row });
              }}
            />
          ))}
        {group.type === "tracks" &&
          group.rows.map((row) => {
            const key = `row:${source.id}:${row.uri}`;
            return (
              <SongRow
                key={row.uri}
                look={look}
                row={row}
                source={source.name}
                queued={queued.has(row.uri)}
                inFolder={kind === "folder" || kind === "playlist"}
                unfolded={level.unfolded.includes(key)}
                onToggle={() => {
                  toggleUnfolded(level.id, key);
                }}
              />
            );
          })}
        {group.type === "artists" &&
          group.rows.map((row) => (
            <ArtistItem
              key={row.uri ?? row.name}
              look={look}
              row={row}
              source={source.id}
            />
          ))}
        {group.type === "albums" &&
          group.rows.map((row) => (
            <AlbumItem
              key={row.uri}
              look={look}
              row={row}
              source={source.id}
              kind={kind === "playlists" ? "playlist" : "album"}
            />
          ))}
      </ul>
      {group.foldable && (
        <button
          type="button"
          className="search-action search-more"
          onClick={() => {
            flushSync(() => {
              toggleUnfolded(level.id, group.key);
            });
            // What was read is gone, so show what the list is now.
            if (shownWhole) {
              heading.current?.scrollIntoView({ block: "nearest" });
            }
          }}
        >
          {shownWhole
            ? `Show fewer ${word.toLowerCase()}`
            : `Show all ${String(group.total)} ${word.toLowerCase()}`}
        </button>
      )}
    </section>
  );
}

function SongRow({
  look,
  row,
  source,
  queued,
  inFolder,
  unfolded,
  onToggle,
}: {
  look: Look;
  row: TrackRow;
  source: string;
  queued: boolean;
  /** A folder or playlist may give only the names of its songs. */
  inFolder: boolean;
  unfolded: boolean;
  onToggle: () => void;
}) {
  const { Cover, Badge } = look;
  const artists = artistsText(row);
  // What is not known is not said.
  const bare = inFolder && row.artists.length === 0 && row.lengthMs === null;
  return (
    <li
      className="search-song"
      data-pick
      tabIndex={-1}
      data-open={unfolded || undefined}
    >
      <Cover entry={row} size="row" />
      <button
        type="button"
        className="search-text"
        aria-expanded={unfolded}
        onClick={onToggle}
      >
        <MusicText
          text={row.title}
          lines={unfolded ? undefined : 2}
          className="search-title leading-[22px]"
        />
        <span className="search-by">
          {!bare && (
            <MusicText
              text={artists}
              lines={unfolded ? undefined : 1}
              className="leading-[18px]"
            />
          )}
          <span className="search-facts" data-queued={queued || undefined}>
            {Badge && <Badge uri={row.uri} />}
            {row.lengthMs !== null && (
              <span className="search-length">{formatTime(row.lengthMs)}</span>
            )}
            {queued && <span className="search-queued">In queue</span>}
          </span>
        </span>
      </button>
      <div className="search-acts">
        {places.map((place) => (
          <AddButton
            key={place}
            look={look}
            place={place}
            uri={row.uri}
            title={row.title}
            word={look.words?.[place] ?? names[place]}
            keyed
          />
        ))}
      </div>
      {unfolded && (
        <dl className="search-details">
          {(
            [
              ["Artists", row.artists.length > 0 && <ArtistLinks song={row} />],
              ["Album", row.album && <AlbumLink song={row} />],
              ["Source", source],
              ["Address", row.uri],
            ] as const
          ).map(
            ([name, value]) =>
              value && (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {typeof value === "string" ? (
                      <MusicText text={value} />
                    ) : (
                      value
                    )}
                  </dd>
                </div>
              ),
          )}
          {row.lengthMs === null && !bare && (
            <div>
              <dt className="sr-only">Length</dt>
              <dd>
                No length: a live stream, or an address that does not play.
              </dd>
            </div>
          )}
        </dl>
      )}
    </li>
  );
}

function ArtistItem({
  look: { Cover, icons },
  row,
  source,
}: {
  look: Look;
  row: ArtistRow;
  source: string;
}) {
  return (
    <li className="search-item" data-pick tabIndex={-1}>
      <button
        type="button"
        data-enter
        onClick={() => {
          openInSearch({
            kind: "artist",
            source,
            uri: row.uri,
            name: row.name,
          });
        }}
      >
        <Cover entry={{ album: row.name, uri: row.uri ?? "" }} size="row" />
        <span className="search-text">
          <MusicText
            text={row.name}
            lines={2}
            className="search-title leading-[22px]"
          />
        </span>
        <icons.open />
      </button>
    </li>
  );
}

function AlbumItem({
  look: { Cover, icons },
  row,
  source,
  kind,
}: {
  look: Look;
  row: AlbumRow;
  source: string;
  kind: "album" | "playlist";
}) {
  const { uri, name, artists } = row;
  return (
    <li className="search-item" data-pick tabIndex={-1}>
      <button
        type="button"
        data-enter
        onClick={() => {
          openInSearch(
            kind === "album"
              ? { kind, source, uri, name, artists }
              : { kind, source, uri, name },
          );
        }}
      >
        <Cover entry={{ album: name, uri }} size="row" />
        <span className="search-text">
          <MusicText
            text={name}
            lines={artists.length ? 1 : 2}
            className="search-title leading-[22px]"
          />
          {artists.length > 0 && (
            <span className="search-by">
              <MusicText
                text={artistsText(row)}
                lines={1}
                className="leading-[18px]"
              />
            </span>
          )}
        </span>
        <icons.open />
      </button>
    </li>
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
