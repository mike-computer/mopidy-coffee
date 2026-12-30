import { ModeButtons } from "../../shared/QueueControls";
import { ConsumeIcon, RandomIcon, RepeatIcon, SingleIcon } from "./icons";

const icons = {
  repeat: <RepeatIcon />,
  random: <RandomIcon />,
  single: <SingleIcon />,
  consume: <ConsumeIcon />,
};

export function Modes() {
  return (
    <div data-slot="modes" className="pour-modes">
      <ModeButtons className="pour-mode" icons={icons} />
    </div>
  );
}
