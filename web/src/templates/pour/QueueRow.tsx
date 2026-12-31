/**
 * One entry of the queue: its drawing, which plays it, its text, which opens the
 * details, and its buttons.
 */
import { memo } from "react";

import { openDialog } from "../../core/dialog";
import { formatTime } from "../../core/position";
import { type RowState, sameEntry } from "../../core/queue";
import { addsAgain } from "../../core/queue-actions";
import type { Entry } from "../../core/store";
import { artistsText } from "../../shared/music";
import { MusicText } from "../../shared/MusicText";
import { PlayEntry, RowActions } from "../../shared/QueueControls";
import { Wait } from "../../shared/Wait";
import { Cover } from "./Cover";
import {
  AddIcon,
  DoneIcon,
  EarlierIcon,
  FrontIcon,
  LaterIcon,
  MoveIcon,
  PlayIcon,
  RemoveIcon,
} from "./icons";

const icons = {
  remove: <RemoveIcon />,
  move: <MoveIcon />,
  front: <FrontIcon />,
  earlier: <EarlierIcon />,
  later: <LaterIcon />,
  done: <DoneIcon />,
};

export const QueueRow = memo(
  function QueueRow({ entry, state }: { entry: Entry; state: RowState }) {
    return (
      <li
        data-tlid={entry.tlid}
        data-pick
        tabIndex={-1}
        data-state={state}
        aria-current={state === "current" ? "true" : undefined}
        className="pour-row"
      >
        <div className="pour-row-in" data-card>
          {state === "current" ? (
            <Cover entry={entry} size="row" />
          ) : (
            <PlayEntry entry={entry} state={state} className="pour-play-entry">
              <Cover entry={entry} size="row" />
              <span className="pour-badge">
                {addsAgain(state) ? <AddIcon /> : <PlayIcon />}
              </span>
            </PlayEntry>
          )}
          <button
            type="button"
            className="pour-row-text"
            data-details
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
            {/* Its room is kept, so that a pause does not move the list. */}
            {state === "next" && (
              <Wait tlid={entry.tlid} className="pour-wait" />
            )}
          </button>
          <RowActions
            entry={entry}
            state={state}
            className="pour-actions"
            icons={icons}
            moveFirst
          />
          {state === "played" && <span className="sr-only">Played</span>}
        </div>
      </li>
    );
  },
  // Every message brings new objects, and Mopidy reuses ids after a restart.
  (before, after) =>
    before.state === after.state && sameEntry(before.entry, after.entry),
);
