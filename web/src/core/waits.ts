/** How long each song to come still has to wait. */
import { createContext, useEffect, useMemo, useState } from "react";

import { positionAt } from "./position";
import { splitQueue } from "./queue";
import { type Entry, useAppState } from "./store";

const TICK = 10_000;

/** For the rows: with a prop, a pause would draw each of them again. */
export const Waits = createContext<Map<number, string>>(new Map());

/** A short wait in minutes, a long one in hours. */
function waitText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes > 90
    ? `in ${String(Math.round(minutes / 60))} h`
    : `in ${String(minutes)} min`;
}

/**
 * The waiting time of each entry after the current one, by `tlid`, as far as it
 * can be known. `queue` is in the order in which it is shown.
 */
export function useWaits(queue: Entry[] | undefined): Map<number, string> {
  const playback = useAppState(({ player }) => player?.playback);
  const receivedAt = useAppState(({ player }) => player?.playbackReceivedAt);
  const inOrder = useAppState(
    ({ player }) =>
      Boolean(player) && !player?.options.random && !player?.options.single,
  );
  const known =
    inOrder &&
    playback?.state === "playing" &&
    (playback.current?.lengthMs ?? null) !== null;
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    if (!known) return;
    const tick = () => {
      setNow(performance.now());
    };
    // At once too, as of now: `now` is from when the times were last known.
    const began = performance.now();
    const first = window.setTimeout(() => {
      setNow(began);
    });
    const timer = window.setInterval(tick, TICK);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [known]);

  return useMemo(() => {
    const waits = new Map<number, string>();
    if (!known || !queue || !playback?.current || receivedAt === undefined) {
      return waits;
    }
    const split = splitQueue(queue, playback, false);
    if (!split.ordered) return waits;
    let wait =
      playback.current.lengthMs! - positionAt(playback, receivedAt, now);
    for (const { tlid, lengthMs } of split.next) {
      waits.set(tlid, waitText(wait));
      if (lengthMs === null) break;
      wait += lengthMs;
    }
    return waits;
  }, [queue, known, playback, receivedAt, now]);
}
