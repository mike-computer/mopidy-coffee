/** The entries along the route, in their groups, and the end of the line. */
import { useRef } from "react";

import { useShowCurrent } from "../../core/page";
import { groupQueue } from "../../core/queue";
import { useAppState } from "../../core/store";
import { QueueRow } from "./QueueRow";
import { Buffer, Through } from "./route";
import { sourceOf } from "./sources";

/**
 * Show the current entry. Where the queue scrolls by itself, only its list
 * moves. Where it is a part of the page, the page moves when the queue is
 * opened: to the entry, below the heading that names it, or to the head of the
 * queue when nothing stands above it.
 */
function showCurrent(list: HTMLElement, opened: boolean): void {
  const row = list.querySelector('[aria-current="true"]');
  if (row) {
    list.scrollTop +=
      row.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }
  if (!opened) return;
  let target = list.closest("section")!;
  if (row) {
    const group = row.closest("section")!;
    if (row.previousElementSibling) target = row as HTMLElement;
    else if (group.previousElementSibling) target = group;
  }
  // A group without a box of its own is laid out as its rows.
  const shown = target.getClientRects().length ? target : row!;
  shown.scrollIntoView({ block: "start", behavior: "instant" });
}

export function QueueList() {
  const queue = useAppState(({ player }) => player?.queue);
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const random = useAppState(({ player }) => player?.options.random) ?? false;
  const list = useRef<HTMLDivElement>(null);
  useShowCurrent((opened) => {
    showCurrent(list.current!, opened);
  });
  const lines = queue?.map((entry) => sourceOf(entry.uri).line) ?? [];
  // Rows come in the queue's order, so they are counted through the groups.
  const index = new Map(queue?.map((entry, i) => [entry.tlid, i]));
  return (
    <div ref={list} className="line-map">
      {queue?.length === 0 && <p className="line-empty">The queue is empty</p>}
      {queue && queue.length > 0 && (
        <div className="line-list">
          {groupQueue(queue, current, random).map(({ id, title, rows }) => {
            const first = index.get(rows[0]!.entry.tlid)!;
            // Shown where it parts the current entry from those above it.
            const shown = id === "now" && first > 0;
            return (
              <section key={id} aria-labelledby={`line-group-${id}`}>
                <h3
                  id={`line-group-${id}`}
                  className={shown ? "line-group" : "sr-only"}
                >
                  {shown && (
                    <Through before={lines[first - 1]!} line={lines[first]!} />
                  )}
                  {title}
                </h3>
                <ol role="list">
                  {rows.map(({ entry, state }) => {
                    const at = index.get(entry.tlid)!;
                    return (
                      <QueueRow
                        key={entry.tlid}
                        entry={entry}
                        state={state}
                        before={lines[at - 1] ?? null}
                        after={lines[at + 1] ?? null}
                      />
                    );
                  })}
                </ol>
              </section>
            );
          })}
          <div className="line-end">
            <Buffer line={lines.at(-1)!} />
            <p>End of the queue</p>
          </div>
        </div>
      )}
    </div>
  );
}
