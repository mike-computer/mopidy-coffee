import { QueueToolButtons } from "../../shared/QueueControls";
import { ClearIcon, ShuffleIcon } from "./icons";

export function QueueTools() {
  return (
    <div data-slot="queue-tools" className="line-tools">
      <QueueToolButtons
        className="line-tool"
        icons={{ shuffle: <ShuffleIcon />, clear: <ClearIcon /> }}
      />
    </div>
  );
}
