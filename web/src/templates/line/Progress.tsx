/** The slider and the times. Only this part and the queue's train follow the time. */
import { useProgress } from "../../core/player";
import { formatTime } from "../../core/position";
import { SeekSlider } from "../../shared/Controls";

export function Progress() {
  const { position, lengthMs } = useProgress();
  return (
    <div data-slot="progress" className="line-progress">
      <span className="line-elapsed">
        {position !== null && formatTime(position)}
      </span>
      <SeekSlider className="line-range line-seek" />
      <span className="line-length">
        {lengthMs !== null && formatTime(lengthMs)}
      </span>
    </div>
  );
}
