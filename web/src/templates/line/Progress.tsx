/** Elapsed time and length. Only this part and the train follow the time. */
import { formatTime, usePosition } from "../../core/position";
import { useAppState } from "../../core/store";

export function Progress() {
  const position = usePosition();
  const length = useAppState(
    ({ player }) => player?.playback.current?.lengthMs ?? null,
  );
  return (
    <div data-slot="progress" className="line-progress">
      {position !== null && <span>{formatTime(position)}</span>}
      {length !== null && <span>{formatTime(length)}</span>}
    </div>
  );
}
