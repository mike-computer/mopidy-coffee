/** The entries, in groups that say what was played and what comes next. */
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

export function QueueList() {
  const queue = useAppState(({ player }) => player?.queue);
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const random = useAppState(({ player }) => player?.options.random) ?? false;
  return (
    <div className="pour-list">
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
