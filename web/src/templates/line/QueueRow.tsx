/** One entry of the queue: a station on the route, its drawing and its text. */
import { memo } from "react";

import { openDialog } from "../../core/dialog";
import { formatTime } from "../../core/position";
import { type RowState, sameEntry } from "../../core/queue";
import type { Entry } from "../../core/store";
import { artistsText } from "../../shared/music";
import { MusicText } from "../../shared/MusicText";
import { Badge } from "./Badge";
import { Cover } from "./Cover";
import { colours, Route, trainLane } from "./route";
import { sourceOf } from "./sources";
import { Train } from "./Train";

export const QueueRow = memo(
  function QueueRow({
    entry,
    state,
    before,
    after,
    headed,
  }: {
    entry: Entry;
    state: RowState;
    /** The lines of the neighbours, which the route comes from and goes to. */
    before: number | null;
    after: number | null;
    /** A heading stands above, through which the route has changed its lane. */
    headed: boolean;
  }) {
    const { line } = sourceOf(entry.uri);
    return (
      <li
        data-tlid={entry.tlid}
        data-state={state}
        aria-current={state === "current" ? "true" : undefined}
        className="line-row"
      >
        <div
          className="line-row-in"
          style={{
            ...colours(line),
            ...(state === "current" && trainLane(line, after)),
          }}
        >
          <Route line={line} before={before} after={after} headed={headed} />
          {state === "current" && <Train />}
          <div className="line-card">
            <Cover entry={entry} size="row" />
            <button
              type="button"
              className="line-row-text"
              data-details
              onClick={() => {
                openDialog({ kind: "song", entry, streamTitle: null });
              }}
            >
              <MusicText
                text={entry.title}
                lines={2}
                className="line-row-title"
              />
              <span className="line-row-by">
                <Badge uri={entry.uri} />
                <MusicText text={artistsText(entry)} lines={1} />
                {entry.lengthMs !== null && (
                  <span>{formatTime(entry.lengthMs)}</span>
                )}
              </span>
            </button>
            {state === "played" && <span className="sr-only">Played</span>}
          </div>
        </div>
      </li>
    );
  },
  // Every message brings new objects, and Mopidy reuses ids after a restart.
  (old, next) =>
    old.state === next.state &&
    old.before === next.before &&
    old.after === next.after &&
    old.headed === next.headed &&
    sameEntry(old.entry, next.entry),
);
