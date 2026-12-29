/** One entry of the queue: its drawing and its text, which opens the details. */
import { memo } from "react";

import { openDialog } from "../../core/dialog";
import { formatTime } from "../../core/position";
import { sameEntry } from "../../core/queue";
import type { Entry } from "../../core/store";
import { artistsText } from "../../shared/music";
import { MusicText } from "../../shared/MusicText";
import { Cover } from "./Cover";

export type RowState = "played" | "current" | "next" | "plain";

export const QueueRow = memo(
  function QueueRow({ entry, state }: { entry: Entry; state: RowState }) {
    return (
      <li
        data-tlid={entry.tlid}
        data-state={state}
        aria-current={state === "current" ? "true" : undefined}
        className="pour-row"
      >
        <div className="pour-row-in">
          <Cover entry={entry} size="row" />
          <button
            type="button"
            className="pour-row-text"
            onClick={() => {
              openDialog({ kind: "song", entry, streamTitle: null });
            }}
          >
            <MusicText
              text={entry.title}
              lines={2}
              className="pour-row-title"
            />
            <span className="pour-row-by">
              <MusicText text={artistsText(entry)} lines={1} />
              {entry.lengthMs !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatTime(entry.lengthMs)}</span>
                </>
              )}
            </span>
          </button>
          {state === "played" && <span className="sr-only">Played</span>}
        </div>
      </li>
    );
  },
  // Every message brings new objects, and Mopidy reuses ids after a restart.
  (before, after) =>
    before.state === after.state && sameEntry(before.entry, after.entry),
);
