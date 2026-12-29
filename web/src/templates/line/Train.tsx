/**
 * The little train on the current entry's piece of line, and the track it has
 * covered. It follows the position; without a length it stands at the station.
 */
import type { CSSProperties } from "react";

import { usePosition } from "../../core/position";
import { useAppState } from "../../core/store";

export function Train() {
  const position = usePosition();
  const length = useAppState(
    ({ player }) => player?.playback.current?.lengthMs ?? null,
  );
  const covered = position !== null && length ? position / length : 0;
  return (
    <div
      className="line-run"
      aria-hidden="true"
      style={{ "--f": Math.min(covered, 1) } as CSSProperties}
    >
      <span className="line-covered" />
      <svg className="line-train" viewBox="0 0 40 20">
        <path className="line-train-body" d="M2 2h27l9 7v2l-9 7H2z" />
        <path d="M7 7h5v6H7zM15 7h5v6h-5zM23 7h5v6h-5z" />
      </svg>
    </div>
  );
}
