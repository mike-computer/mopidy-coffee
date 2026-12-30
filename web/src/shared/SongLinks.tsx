/** The artists and the album of a song, as ways to their pages. */
import type { Entry } from "../core/store";
import { openInSearch, submitSearch } from "../core/search-page";
import { MusicText } from "./MusicText";

type Song = Pick<Entry, "artists" | "album" | "albumUri" | "artistUris">;

/** A page knows only the address of a song; its scheme names the source. */
const sourceOf = (uri: string) => uri.slice(0, uri.indexOf(":")).toLowerCase();

type Props = {
  song: Song;
  className?: string;
  /** Called before the way is taken, by the dialog that has to close. */
  onLeave?: () => void;
};

/** Without `onLeave`, an artist without an address is only a name. */
export function ArtistLinks({ song, className, onLeave }: Props) {
  return (
    <span className={`search-links ${className ?? ""}`}>
      {song.artists.map((name, index) => {
        const uri = song.artistUris?.[index];
        // Inside the popup, a search would replace what is being looked at.
        if (!uri && !onLeave) return <MusicText key={name} text={name} />;
        return (
          <LinkButton
            key={name}
            text={name}
            onPress={() => {
              onLeave?.();
              if (!uri) submitSearch(name);
              else {
                const source = sourceOf(uri);
                openInSearch({ kind: "artist", source, uri, name });
              }
            }}
          />
        );
      })}
    </span>
  );
}

export function AlbumLink({ song, className, onLeave }: Props) {
  const { album: name, albumUri: uri } = song;
  if (!name) return null;
  if (!uri) return <MusicText text={name} />;
  return (
    <span className={`search-links ${className ?? ""}`}>
      <LinkButton
        text={name}
        onPress={() => {
          onLeave?.();
          openInSearch({
            kind: "album",
            source: sourceOf(uri),
            uri,
            name,
            artists: [],
          });
        }}
      />
    </span>
  );
}

function LinkButton({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <button type="button" className="search-link" onClick={onPress}>
      <MusicText text={text} />
    </button>
  );
}
