/** The queue: a route below the sign. It is always there. */
import type { RefObject } from "react";

import { showCurrentAgain } from "../../core/page";
import { splitQueue } from "../../core/queue";
import { useAppState } from "../../core/store";
import { Modes } from "./Modes";
import { QueueList } from "./QueueList";
import { QueueTools } from "./QueueTools";

const songs = (count: number) =>
  `${String(count)} ${count === 1 ? "song" : "songs"}`;

/**
 * How much is in the queue: what is to come, where the order tells. It is a
 * link that brings the current song to the top, at the queue's address.
 */
function Count() {
  const count = useAppState(({ player }) => {
    if (!player) return "";
    const split = splitQueue(
      player.queue,
      player.playback,
      player.options.random,
    );
    if (!split.ordered) return songs(split.entries.length);
    if (split.next.length) return `${String(split.next.length)} to come`;
    return split.current ? "Last song" : "All played";
  });
  if (!count) return null;
  return (
    <a href="#/queue" className="line-count" onClick={showCurrentAgain}>
      {count}
      <span className="sr-only">, show the current song</span>
    </a>
  );
}

export function Queue({
  heading,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <section className="line-queue" aria-labelledby="line-queue-heading">
      <header className="line-queue-head">
        <h2
          id="line-queue-heading"
          ref={heading}
          tabIndex={-1}
          data-queue-heading
        >
          Queue
        </h2>
        <Count />
        <QueueTools />
        <Modes />
      </header>
      <QueueList />
    </section>
  );
}
