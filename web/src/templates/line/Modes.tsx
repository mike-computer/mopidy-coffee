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
    <div data-slot="modes" className="line-modes">
      <ModeButtons className="line-mode" icons={icons} />
    </div>
  );
}
