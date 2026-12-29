import { useTransport } from "../../core/player";
import { ControlButton } from "../../shared/Controls";
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from "./icons";

export function Transport() {
  const { previous, play, next } = useTransport();
  return (
    <div data-slot="transport" className="line-transport">
      <ControlButton {...previous} className="line-tb">
        <PreviousIcon />
      </ControlButton>
      <ControlButton {...play} className="line-tb line-play">
        {play.playing ? <PauseIcon /> : <PlayIcon />}
      </ControlButton>
      <ControlButton {...next} className="line-tb">
        <NextIcon />
      </ControlButton>
    </div>
  );
}
