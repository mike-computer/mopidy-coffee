/**
 * The search popup: what it shows and does. A look gives it its icons and
 * drawings, and styles it under its own class.
 */
import {
  type ComponentType,
  type CSSProperties,
  type RefObject,
  useMemo,
  useRef,
} from "react";
import { flushSync } from "react-dom";

import { type Place, queuedUris, useAdd, useAddedText } from "../core/add";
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

export type Look = {
  /** The look's class, under which it styles the popup. */
  className: string;
  icons: Record<
    "search" | "clear" | "close" | "back" | "open" | Place | "done",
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
      hasResults={Boolean(level && level.arrived.length > 0)}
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
            <Results look={look} level={level} queued={queued} />
          </>
        ) : (
          <StartPage list={list} />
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

/** The head of an opened artist or album, and of a link to several songs. */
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
      <h2 className="search-name">
        <MusicText
          text={subject.kind === "browse" ? "Folders" : subject.name}
        />
      </h2>
      <p className="search-kind">
        {subject.kind !== "album" ? (
          subject.kind === "artist" ? (
            "Artist"
          ) : null
        ) : (
          <MusicText
            text={
              subject.artists.length
                ? `Album by ${subject.artists.join(", ")}`
                : "Album"
            }
          />
        )}
      </p>
      {subject.kind === "album" && (
        <AddAll look={look} uri={subject.uri} title={subject.name} />
      )}
    </div>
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

function AddAll(props: { look: Look; uri: string; title: string }) {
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
  keyed = false,
}: {
  look: Look;
  place: Place;
  uri: string;
  title: string;
  word: string;
  /** A button of a result, which a shortcut stands for. */
  keyed?: boolean;
}) {
  const { pending, added, disabled, onPress } = useAdd(uri, title, place);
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

function StartPage({ list }: { list: RefObject<HTMLDivElement | null> }) {
  const recent = useSearch(({ recent }) => recent);
  if (recent.length === 0) {
    return (
      <p className="search-empty">
        Search all your music sources at once, or paste a link to a song, album
        or playlist.
      </p>
    );
  }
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
  const groups = groupsOf(level, { kind, source: wanted });
  const sources = [...new Set(groups.map(({ source }) => source.id))];
  return (
    <>
      {groups.length === 0 && <Missing level={level} />}
      {sources.map((id) => {
        const own = groups.filter(({ source }) => source.id === id);
        const songs = own.filter(({ type }) => type === "tracks");
        const others = own.filter(({ type }) => type !== "tracks");
        return (
          <div key={id} className="search-block">
            {[songs, others].map(
              (column, index) =>
                column.length > 0 && (
                  <div
                    key={index}
                    className={index ? "search-others" : "search-songs"}
                  >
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
      {level.status === "searching" && <Placeholders />}
    </>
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
  const word = headings[group.type];
  const heading = useRef<HTMLHeadingElement>(null);
  const shownWhole = level.unfolded.includes(group.key);
  return (
    <section>
      <h2 ref={heading} className="search-heading">
        {/* One string: in three text nodes, axe cannot judge the contrast. */}
        <MusicText text={`${word} · ${source.name}`} lines={1} />
      </h2>
      <ul role="list">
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
            <AlbumItem key={row.uri} look={look} row={row} source={source.id} />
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
  unfolded,
  onToggle,
}: {
  look: Look;
  row: TrackRow;
  source: string;
  queued: boolean;
  unfolded: boolean;
  onToggle: () => void;
}) {
  const { Cover, Badge } = look;
  const artists = artistsText(row);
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
          <MusicText
            text={artists}
            lines={unfolded ? undefined : 1}
            className="leading-[18px]"
          />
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
              ["Album", row.album],
              ["Source", source],
              ["Address", row.uri],
            ] as const
          ).map(
            ([name, value]) =>
              value && (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    <MusicText text={value} />
                  </dd>
                </div>
              ),
          )}
          {row.lengthMs === null && (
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
}: {
  look: Look;
  row: AlbumRow;
  source: string;
}) {
  const { uri, name, artists } = row;
  return (
    <li className="search-item" data-pick tabIndex={-1}>
      <button
        type="button"
        data-enter
        onClick={() => {
          openInSearch({ kind: "album", source, uri, name, artists });
        }}
      >
        <Cover entry={{ album: name, uri }} size="row" />
        <span className="search-text">
          <MusicText
            text={name}
            lines={1}
            className="search-title leading-[22px]"
          />
          <span className="search-by">
            <MusicText
              text={artistsText(row)}
              lines={1}
              className="leading-[18px]"
            />
          </span>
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
