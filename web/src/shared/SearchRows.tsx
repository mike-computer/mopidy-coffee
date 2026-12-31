/** What the search popup lists, with the buttons that add it to the queue. */
import { type ComponentType, memo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { type ListKind, type Place, useAdd } from "../core/add";
import { offeredJumps } from "../core/jumps";
import { formatTime } from "../core/position";
import {
  type AlbumRow,
  type ArtistRow,
  type Group,
  type Level,
  toggleUnfolded,
  type TrackRow,
} from "../core/search";
import { openInSearch } from "../core/search-page";
import { type ShortcutId, useTooltip } from "../core/shortcuts";
import type { Entry } from "../core/store";
import { addressBehind, artistsText } from "./music";
import { MusicText } from "./MusicText";
import { AlbumLink, ArtistLinks } from "./SongLinks";

export type Look = {
  /** The look's class, under which it styles the popup. */
  className: string;
  icons: Record<
    | "search"
    | "clear"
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
    size: "tile";
  }>;
  /** The source of a song. */
  Badge?: ComponentType<{ uri: string }>;
};

const names: Record<Place, string> = {
  now: "Play now",
  next: "Play next",
  end: "Add to queue",
};

const keysOf: Record<Place, ShortcutId> = {
  now: "addNow",
  next: "addNext",
  end: "addEnd",
};

type Adding = { look: Look; uri: string; title: string; list?: ListKind };

/** The queue comes first; the ways past it take a second press. */
export function AddAll(props: Adding) {
  const [more, setMore] = useState(false);
  const jumps = offeredJumps();
  return (
    <>
      <div className="search-all">
        <AddButton {...props} place="end" name="Add all to queue" main />
        {jumps.length > 0 && (
          <button
            type="button"
            className="search-add"
            aria-expanded={more}
            aria-label={`More for ${props.title}`}
            onClick={() => {
              setMore(!more);
            }}
          >
            {more ? "Less" : "More"}
          </button>
        )}
      </div>
      {more && <Jumps {...props} />}
    </>
  );
}

/** "Play next" and "Play now", as far as they are not switched off. */
function Jumps(props: Adding & { keyed?: boolean }) {
  const jumps = offeredJumps();
  if (jumps.length === 0) return null;
  return (
    <div className="search-jumps">
      {jumps.map((place) => (
        <AddButton key={place} {...props} place={place} />
      ))}
    </div>
  );
}

function AddButton({
  look: { icons },
  place,
  uri,
  title,
  name = names[place],
  list,
  main = false,
  keyed = false,
}: Adding & {
  place: Place;
  name?: string;
  /** The one that is meant to be pressed. */
  main?: boolean;
  /** A button of a result, which a shortcut stands for. */
  keyed?: boolean;
}) {
  const { pending, added, disabled, onPress } = useAdd(uri, title, place, list);
  const tooltip = useTooltip();
  const Icon = added ? icons.done : icons[place];
  return (
    <button
      type="button"
      className={`search-add ${main ? "search-main" : ""}`}
      data-place={place}
      aria-label={`${name}: ${title}`}
      title={keyed ? tooltip(keysOf[place], name) : undefined}
      aria-busy={pending || undefined}
      // Not `disabled`: it keeps the focus when random mode is switched on.
      aria-disabled={disabled || undefined}
      onClick={onPress}
    >
      <Icon />
      <span className="search-word">{name}</span>
    </button>
  );
}

export function FolderItem({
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

const headings = {
  folders: "Folders",
  tracks: "Songs",
  artists: "Artists",
  albums: "Albums",
};

export function List({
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
                queued={queued.has(row.uri)}
                inFolder={kind === "folder" || kind === "playlist"}
                unfolded={level.unfolded.includes(key)}
                level={level.id}
                id={key}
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

/** Kept as it is while others change: a list may have hundreds. */
const SongRow = memo(function SongRow({
  look,
  row,
  queued,
  inFolder,
  unfolded,
  level,
  id,
}: {
  look: Look;
  row: TrackRow;
  queued: boolean;
  /** A folder or playlist may give only the names of its songs. */
  inFolder: boolean;
  unfolded: boolean;
  level: number;
  /** Names the row among what is unfolded. */
  id: string;
}) {
  const { Cover, Badge } = look;
  const { uri, title, album, lengthMs } = row;
  const known = row.artists.length > 0;
  // What is not known is not said.
  const bare = inFolder && !known && lengthMs === null;
  const address = addressBehind(row);
  const adding = { look, uri, title, keyed: true };
  return (
    <li
      className="search-song"
      data-pick
      tabIndex={-1}
      data-open={unfolded || undefined}
    >
      <Cover entry={row} size="tile" />
      <button
        type="button"
        className="search-text"
        aria-expanded={unfolded}
        onClick={() => {
          toggleUnfolded(level, id);
        }}
      >
        <MusicText
          text={title}
          lines={unfolded ? undefined : 2}
          className="search-title leading-[22px]"
        />
        <span className="search-by">
          {/* Unfolded, they are below, as ways to their pages. */}
          {!bare && !(unfolded && known) && (
            <MusicText
              text={artistsText(row)}
              lines={1}
              className="leading-[18px]"
            />
          )}
          <span className="search-facts" data-queued={queued || undefined}>
            {Badge && <Badge uri={uri} />}
            {lengthMs !== null && (
              <span className="search-length">{formatTime(lengthMs)}</span>
            )}
            {queued && <span className="search-queued">In queue</span>}
          </span>
        </span>
      </button>
      <AddButton {...adding} place="end" />
      {/* Always there for the keys; seen only when the row is unfolded. */}
      <div className="search-under">
        {unfolded && (known || album) && (
          <dl className="search-credits">
            {known && (
              <div>
                <dt className="sr-only">Artists</dt>
                <dd>
                  <ArtistLinks song={row} />
                </dd>
              </div>
            )}
            {album && (
              <div>
                <dt className="sr-only">Album</dt>
                <dd>
                  <AlbumLink song={row} />
                </dd>
              </div>
            )}
          </dl>
        )}
        {unfolded && address && (
          <p className="search-hint">
            <MusicText text={address} />
          </p>
        )}
        {unfolded && lengthMs === null && !bare && (
          <p className="search-hint">
            No length: a live stream, or an address that does not play.
          </p>
        )}
        <Jumps {...adding} />
      </div>
    </li>
  );
});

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
        <Cover entry={{ album: row.name, uri: row.uri ?? "" }} size="tile" />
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
        <Cover entry={{ album: name, uri }} size="tile" />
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
