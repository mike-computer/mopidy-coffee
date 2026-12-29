import { useEffect, useState } from "react";

import type { State } from "../api/messages";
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
  return positionAt(playback, receivedAt, now);
}

/** Where a track is at `now`, told by the server at `receivedAt`. */
export function positionAt(
  playback: State["playback"],
  receivedAt: number,
  now: number,
): number {
  // `now` is older than the sample until the first tick after a message.
  const elapsed =
    playback.state === "playing" ? Math.max(0, now - receivedAt) : 0;
  const position = playback.positionMs + elapsed;
  return Math.min(position, playback.current?.lengthMs ?? Infinity);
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

/** For screen readers: 95 is "1 minute 35", and 35 is "35 seconds". */
export function spokenTime(seconds: number): string {
  const count = (value: number, unit: string) =>
    `${String(value)} ${unit}${value === 1 ? "" : "s"}`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = seconds % 60;
  const words = [];
  if (hours) words.push(count(hours, "hour"));
  if (minutes) words.push(count(minutes, "minute"));
  // Right after the minutes, the number alone is understood.
  if (rest) words.push(minutes ? String(rest) : count(rest, "second"));
  return words.join(" ") || count(0, "second");
}
