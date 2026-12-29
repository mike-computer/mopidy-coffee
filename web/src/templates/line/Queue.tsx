/** The queue: a route below the sign. It is always there. */
import type { RefObject } from "react";

import { useAppState } from "../../core/store";
import { splitQueue } from "../../core/queue";
import { Modes } from "./Modes";
import { QueueList } from "./QueueList";
import { QueueTools } from "./QueueTools";

const songs = (count: number) =>
  `${String(count)} ${count === 1 ? "song" : "songs"}`;

/** How much is in the queue: what is to come, where the order tells. */
function Count() {
  const count = useAppState(({ player }) => {
    if (!player) return "";
    const split = splitQueue(
      player.queue,
      player.playback.current,
      player.options.random,
    );
    if (!split.ordered) return songs(split.entries.length);
    return split.next.length ? `${String(split.next.length)} to come` : "";
  });
  return <p className="line-count">{count}</p>;
}

export function Queue({
  heading,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <section className="line-queue" aria-labelledby="line-queue-heading">
      <header className="line-queue-head">
        <h2 id="line-queue-heading" ref={heading} tabIndex={-1}>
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
