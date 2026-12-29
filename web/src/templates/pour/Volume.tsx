import { useMute, useVolume } from "../../core/player";
import { ControlButton, VolumeSlider } from "../../shared/Controls";
import { MutedIcon, VolumeIcon } from "./icons";

export function Volume() {
  const mute = useMute();
  const { volume, muted } = useVolume();
  return (
    <div data-slot="volume" className="pour-volume">
      <ControlButton {...mute} className="pour-tap pour-mute">
        {muted ? <MutedIcon /> : <VolumeIcon />}
      </ControlButton>
      <VolumeSlider className="pour-range" />
      {/* The slider's value already says this. */}
      <span className="pour-level" aria-hidden="true">
        {volume === null ? "–" : muted ? "Off" : volume}
      </span>
    </div>
  );
}
