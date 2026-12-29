/** The way to the queue on small screens, with how much is in it. */
import type { RefObject } from "react";

import { useAppState } from "../../core/store";
import { splitQueue } from "../../core/queue";
import { QueueIcon } from "./icons";

const songs = (count: number) =>
  `${String(count)} ${count === 1 ? "song" : "songs"}`;

export function QueueLink({
  link,
}: {
  link: RefObject<HTMLAnchorElement | null>;
}) {
  const count = useAppState(({ player }) => {
    if (!player) return "";
    const split = splitQueue(
      player.queue,
      player.playback.current,
      player.options.random,
    );
    if (!split.ordered) return songs(split.entries.length);
    return split.next.length ? `${String(split.next.length)} next` : "";
  });
  return (
    <a href="#/queue" ref={link} className="pour-queue-link">
      <QueueIcon />
      <span className="pour-queue-words">
        Queue <span className="pour-count">{count}</span>
      </span>
    </a>
  );
}
