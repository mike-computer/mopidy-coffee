/** The background: the still picture of the ink, and above it the drifting one. */
import { useEffect, useRef } from "react";

import { useAppState } from "../../core/store";
import { startDrift } from "./drift";

export function Pool({
  picture,
}: {
  /** The URL of the picture. A new one needs a new `Pool`, by its `key`. */
  picture: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drift = useRef<ReturnType<typeof startDrift> | null>(null);
  const playing = useAppState(
    ({ player }) => player?.playback.state === "playing",
  );

  useEffect(() => {
    const started = startDrift(canvas.current!, picture);
    drift.current = started;
    return () => {
      started.stop();
    };
  }, [picture]);

  // After the effect above, which has made the drift.
  useEffect(() => {
    drift.current?.setPlaying(playing);
  }, [playing, picture]);

  return (
    <div
      className="pour-pool"
      aria-hidden="true"
      style={{ backgroundImage: `url("${picture}")` }}
    >
      <canvas ref={canvas} hidden />
    </div>
  );
}
