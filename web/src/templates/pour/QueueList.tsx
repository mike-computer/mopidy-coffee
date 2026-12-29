/** The entries, in groups that say what was played and what comes next. */
import { useRef } from "react";

import { useShowCurrent } from "../../core/page";
import { splitQueue } from "../../core/queue";
import { type Entry, useAppState } from "../../core/store";
import { QueueRow, type RowState } from "./QueueRow";

type Group = {
  id: string;
  title: string;
  rows: { entry: Entry; state: RowState }[];
};

function groups(
  queue: Entry[],
  current: Entry | null,
  random: boolean,
): Group[] {
  const split = splitQueue(queue, current, random);
  const marked = (entries: Entry[], state: RowState) =>
    entries.map((entry) => ({ entry, state }));
  if (!split.ordered) {
    // The current entry is marked also where the order claims nothing.
    const rows: Group["rows"] = split.entries.map((entry) => ({
      entry,
      state: entry.tlid === current?.tlid ? "current" : "plain",
    }));
    return [{ id: "all", title: "In the queue", rows }];
  }
  return [
    {
      id: "played",
      title: "Played",
      rows: marked(split.played, "played"),
    },
    {
      id: "now",
      title: "Playing now",
      rows: marked([split.current], "current"),
    },
    { id: "next", title: "Next", rows: marked(split.next, "next") },
  ];
}

/** Put the current entry at the top, below the heading that names it. */
function showCurrent(list: HTMLElement): void {
  const row = list.querySelector('[aria-current="true"]');
  if (!row) return;
  // In a group of many, the entry itself; else its heading comes with it.
  const target = row.previousElementSibling ? row : row.closest("section")!;
  list.scrollTop +=
    target.getBoundingClientRect().top - list.getBoundingClientRect().top;
}

export function QueueList() {
  const queue = useAppState(({ player }) => player?.queue);
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const random = useAppState(({ player }) => player?.options.random) ?? false;
  const list = useRef<HTMLDivElement>(null);
  useShowCurrent(() => {
    showCurrent(list.current!);
  });
  return (
    <div ref={list} className="pour-list">
      {queue?.length === 0 && <p className="pour-empty">The queue is empty</p>}
      {queue &&
        groups(queue, current, random)
          .filter(({ rows }) => rows.length > 0)
          .map(({ id, title, rows }) => (
            <section key={id} aria-labelledby={`pour-group-${id}`}>
              <h3 id={`pour-group-${id}`} className="pour-group">
                {title}
              </h3>
              <ol role="list">
                {rows.map(({ entry, state }) => (
                  <QueueRow key={entry.tlid} entry={entry} state={state} />
                ))}
              </ol>
            </section>
          ))}
    </div>
  );
}
