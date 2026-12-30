import { useTransport } from "../../core/player";
import { useTooltip } from "../../core/shortcuts";
import { ControlButton } from "../../shared/Controls";
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from "./icons";

export function Transport() {
  const { previous, play, next } = useTransport();
  const tooltip = useTooltip();
  return (
    <div data-slot="transport" className="pour-transport">
      <ControlButton {...previous} className="pour-tap">
        <PreviousIcon />
      </ControlButton>
      <ControlButton
        {...play}
        title={tooltip("play", play.label)}
        className="pour-play"
      >
        {play.playing ? <PauseIcon /> : <PlayIcon />}
      </ControlButton>
      <ControlButton {...next} className="pour-tap">
        <NextIcon />
      </ControlButton>
    </div>
  );
}
