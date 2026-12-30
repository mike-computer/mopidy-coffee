/**
 * The search popup: what it shows and does. A look gives it its icons and
 * drawings, and styles it under its own class.
 */
import { type ComponentType, type RefObject, useRef } from "react";

import {
  type AlbumRow,
  type ArtistRow,
  clearRecent,
  type Group,
  groupsOf,
  type Level,
  noteOf,
  retry,
  setDraft,
  stopSearch,
  type TrackRow,
  useSearch,
} from "../core/search";
import {
  closeSearch,
  resetSearch,
  submitSearch,
  useSearchDepth,
} from "../core/search-page";
import { formatTime } from "../core/position";
import type { Entry } from "../core/store";
import { Messages } from "./Messages";
import { artistsText } from "./music";
import { MusicText } from "./MusicText";
import { SearchDialog } from "./SearchDialog";

export type Look = {
  /** The look's class, under which it styles the popup. */
  className: string;
  icons: Record<"search" | "clear" | "close" | "back" | "open", ComponentType>;
  Cover: ComponentType<{
    entry: Pick<Entry, "album" | "uri">;
    size: "row";
  }>;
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
  const level = useSearch(
    ({ levels }) => levels[Math.min(depth, levels.length) - 1],
  );
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const note = level && noteOf(level);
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
      {level && note && <NoteLine level={level} note={note} />}
      <div
        ref={list}
        className="search-list"
        tabIndex={-1}
        role="region"
        aria-label="Results"
      >
        {level ? (
          <Results look={look} level={level} />
        ) : (
          <StartPage list={list} />
        )}
      </div>
      {/* The plate of the page is inert behind the dialog. */}
      <div className="search-notice">
        <Messages />
      </div>
      <p role="status" className="sr-only">
        {note?.text}
      </p>
    </SearchDialog>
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
        onClick={closeSearch}
      >
        <icons.close />
      </button>
    </form>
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
          <li key={text}>
            <button
              type="button"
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

const headings = { tracks: "Songs", artists: "Artists", albums: "Albums" };

function Results({ look, level }: { look: Look; level: Level }) {
  const groups = groupsOf(level, { kind: "all", source: null });
  const sources = [...new Set(groups.map(({ source }) => source.id))];
  return (
    <>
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
                      <List key={group.type} look={look} group={group} />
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

function List({ look, group }: { look: Look; group: Group }) {
  return (
    <section>
      {/* One string: in three text nodes, axe cannot judge the contrast. */}
      <h2 className="search-heading">
        <MusicText
          text={`${headings[group.type]} · ${group.source.name}`}
          lines={1}
        />
      </h2>
      <ul role="list">
        {group.type === "tracks" &&
          group.rows.map((row) => (
            <SongRow key={row.uri} look={look} row={row} />
          ))}
        {group.type === "artists" &&
          group.rows.map((row) => (
            <ArtistItem key={row.uri ?? row.name} look={look} row={row} />
          ))}
        {group.type === "albums" &&
          group.rows.map((row) => (
            <AlbumItem key={row.uri} look={look} row={row} />
          ))}
      </ul>
    </section>
  );
}

function SongRow({
  look: { Cover, Badge },
  row,
}: {
  look: Look;
  row: TrackRow;
}) {
  return (
    <li className="search-song">
      <Cover entry={row} size="row" />
      <div className="search-text">
        <MusicText text={row.title} lines={2} className="search-title" />
        <span className="search-by">
          <MusicText text={artistsText(row)} lines={1} />
          <span className="search-facts">
            {Badge && <Badge uri={row.uri} />}
            {row.lengthMs !== null && (
              <span className="search-length">{formatTime(row.lengthMs)}</span>
            )}
          </span>
        </span>
      </div>
    </li>
  );
}

function ArtistItem({ look: { Cover }, row }: { look: Look; row: ArtistRow }) {
  return (
    <li className="search-item">
      <Cover entry={{ album: row.name, uri: row.uri ?? "" }} size="row" />
      <MusicText text={row.name} lines={2} className="search-title" />
    </li>
  );
}

function AlbumItem({ look: { Cover }, row }: { look: Look; row: AlbumRow }) {
  return (
    <li className="search-item">
      <Cover entry={{ album: row.name, uri: row.uri }} size="row" />
      <span className="search-text">
        <MusicText text={row.name} lines={1} className="search-title" />
        <span className="search-by">
          <MusicText text={artistsText(row)} lines={1} />
        </span>
      </span>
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
