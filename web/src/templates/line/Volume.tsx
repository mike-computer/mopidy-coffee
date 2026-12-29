import { useMute, useVolume } from "../../core/player";
import { ControlButton, VolumeSlider } from "../../shared/Controls";
import { MutedIcon, VolumeIcon } from "./icons";

export function Volume() {
  const mute = useMute();
  const { volume, muted } = useVolume();
  return (
    <div data-slot="volume" className="line-volume">
      <ControlButton {...mute} className="line-mute">
        {muted ? <MutedIcon /> : <VolumeIcon />}
      </ControlButton>
      <VolumeSlider className="line-range line-knob" />
      {/* The slider's value already says this. */}
      <span className="line-level" aria-hidden="true">
        {volume === null ? "–" : muted ? "Off" : volume}
      </span>
    </div>
  );
}
