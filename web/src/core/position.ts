import { useEffect, useState } from "react";

import { useAppState } from "./store";

const TICK = 250;

/**
 * The playback position in milliseconds, or null without a current track.
 *
 * Only components that call this render again while the position moves.
 */
export function usePosition(): number | null {
  const playback = useAppState(({ player }) => player?.playback);
  const receivedAt = useAppState(({ player }) => player?.playbackReceivedAt);
  const playing = playback?.state === "playing";
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setNow(performance.now());
    }, TICK);
    return () => {
      window.clearInterval(timer);
    };
  }, [playing]);

  if (!playback?.current || receivedAt === undefined) return null;
  // `now` is older than the sample until the first tick after a message.
  const elapsed = playing ? Math.max(0, now - receivedAt) : 0;
  const position = playback.positionMs + elapsed;
  return Math.min(position, playback.current.lengthMs ?? Infinity);
}

/** 61000 is "1:01", and from an hour on 3661000 is "1:01:01". */
export function formatTime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours
    ? `${String(hours)}:${pad(minutes % 60)}:${pad(seconds % 60)}`
    : `${String(minutes)}:${pad(seconds % 60)}`;
}
