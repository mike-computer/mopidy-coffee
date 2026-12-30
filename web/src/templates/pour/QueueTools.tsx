import { QueueToolButtons } from "../../shared/QueueControls";
import { RandomIcon } from "./icons";

export function QueueTools() {
  return (
    <div data-slot="queue-tools" className="pour-tools">
      <QueueToolButtons
        className="pour-tool"
        icons={{ shuffle: <RandomIcon />, clear: null }}
      />
    </div>
  );
}
