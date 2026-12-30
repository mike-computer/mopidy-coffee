import { useTransport } from "../../core/player";
import { useTooltip } from "../../core/shortcuts";
import { ControlButton } from "../../shared/Controls";
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from "./icons";

export function Transport() {
  const { previous, play, next } = useTransport();
  const tooltip = useTooltip();
  return (
    <div data-slot="transport" className="line-transport">
      <ControlButton {...previous} className="line-tb">
        <PreviousIcon />
      </ControlButton>
      <ControlButton
        {...play}
        title={tooltip("play", play.label)}
        className="line-tb line-play"
      >
        {play.playing ? <PauseIcon /> : <PlayIcon />}
      </ControlButton>
      <ControlButton {...next} className="line-tb">
        <NextIcon />
      </ControlButton>
    </div>
  );
}
