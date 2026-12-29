/** Elapsed time and length. Only this part follows the passing time. */
import { formatTime, usePosition } from "../../core/position";
import { useAppState } from "../../core/store";

export function Progress() {
  const position = usePosition();
  const length = useAppState(
    ({ player }) => player?.playback.current?.lengthMs ?? null,
  );
  return (
    <div data-slot="progress" className="pour-progress">
      {position !== null && <span>{formatTime(position)}</span>}
      {length !== null && <span>{formatTime(length)}</span>}
    </div>
  );
}
