/** The title and by-line of the current track. */
import { openDialog } from "../../core/dialog";
import { usePage } from "../../core/page";
import { useHasEnded } from "../../core/player";
import { useAppState } from "../../core/store";
import { byLine, titleSize } from "../../shared/music";
import { MusicText } from "../../shared/MusicText";

export function Song() {
  const ended = useHasEnded();
  const known = useAppState(({ player }) => player !== null);
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const streamTitle =
    useAppState(({ player }) => player?.playback.streamTitle) ?? null;
  const open = usePage() === "queue";

  if (!current) {
    return (
      <div data-slot="song" className="pour-song">
        <div className="pour-title" data-size="m">
          {known && (
            <p className="pour-nothing">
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
    <div data-slot="song" className="pour-song">
      <h2 className="pour-title" data-size={size}>
        <button
          type="button"
          className="pour-title-button"
          onClick={() => {
            openDialog({ kind: "song", entry: current, streamTitle });
          }}
        >
          <MusicText
            text={current.title}
            lines={2}
            fit={size !== "s"}
            className="pour-title-text"
          />
          {/* With the queue open, a small screen shows this instead of the
              by-line: one line of title alone is too small to tap. */}
          {open && (
            <span className="pour-short-by">
              <MusicText text={artists} lines={1} />
            </span>
          )}
        </button>
      </h2>
      <p className="pour-byline">
        <MusicText text={artists} lines={1} />
        {album && (
          <>
            <span aria-hidden="true">·</span>
            <MusicText text={album} lines={1} className="pour-album" />
          </>
        )}
      </p>
    </div>
  );
}
