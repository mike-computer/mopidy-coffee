/** The title of the current track on the sign, its drawing and by-line. */
import { openDialog } from "../../core/dialog";
import { useHasEnded } from "../../core/player";
import { useAppState } from "../../core/store";
import { byLine, titleSize } from "../../shared/music";
import { MusicText } from "../../shared/MusicText";
import { Badge } from "./Badge";
import { Cover } from "./Cover";

export function Song() {
  const ended = useHasEnded();
  const known = useAppState(({ player }) => player !== null);
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const streamTitle =
    useAppState(({ player }) => player?.playback.streamTitle) ?? null;

  if (!current) {
    return (
      <div data-slot="song" className="line-song">
        <div className="line-title">
          {known && (
            <p className="line-nothing">
              {ended ? "All songs were played" : "Nothing is playing"}
            </p>
          )}
        </div>
      </div>
    );
  }
  const size = titleSize(current.title);
  const { artists, album } = byLine(current, streamTitle);
  return (
    <div data-slot="song" className="line-song">
      <h2 className="line-title" data-size={size}>
        <button
          type="button"
          className="line-title-button"
          onClick={() => {
            openDialog({ kind: "song", entry: current, streamTitle });
          }}
        >
          <MusicText
            text={current.title}
            lines={size === "s" || size === "m" ? 3 : 2}
            fit={size !== "s"}
            className="line-title-text"
          />
        </button>
      </h2>
      <Cover entry={current} size="sign" />
      <div className="line-by">
        <MusicText text={artists} lines={2} className="line-artists" />
        <p className="line-from">
          <Badge uri={current.uri} />
          {album && <MusicText text={album} lines={1} className="line-album" />}
        </p>
      </div>
    </div>
  );
}
