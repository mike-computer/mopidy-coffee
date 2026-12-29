/** The slider and the times. Only this part follows the passing time. */
import { useProgress } from "../../core/player";
import { formatTime } from "../../core/position";
import { SeekSlider } from "../../shared/Controls";

export function Progress() {
  const { position, lengthMs } = useProgress();
  return (
    <div data-slot="progress" className="pour-progress">
      <SeekSlider className="pour-range pour-seek" />
      <div className="pour-times">
        <span>{position !== null && formatTime(position)}</span>
        <span>{lengthMs !== null && formatTime(lengthMs)}</span>
      </div>
    </div>
  );
}
