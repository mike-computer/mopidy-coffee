/** The entries, in groups that say what was played and what comes next. */
import { useRef } from "react";

import { useShowCurrent } from "../../core/page";
import { groupQueue, useQueue } from "../../core/queue";
import { useAppState } from "../../core/store";
import { useWaits } from "../../core/waits";
import { QueueRow } from "./QueueRow";

/** Put the current entry at the top, below the heading that names it. */
function showCurrent(list: HTMLElement): void {
  const row =
    list.querySelector('[aria-current="true"]') ??
    // After the last song, what was added since.
    list.querySelector('[data-state="played"] ~ [data-state="next"]');
  if (!row) return;
  // In a group of many, the entry itself; else its heading comes with it.
  const above = row.previousElementSibling!;
  const target = above.hasAttribute("data-tlid") ? row : above;
  list.scrollTop +=
    target.getBoundingClientRect().top - list.getBoundingClientRect().top;
}

export function QueueList() {
  const queue = useQueue();
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  const heard = useAppState(({ player }) => player?.playback.heard);
  const random = useAppState(({ player }) => player?.options.random) ?? false;
  const waits = useWaits(queue);
  const list = useRef<HTMLDivElement>(null);
  useShowCurrent(() => {
    showCurrent(list.current!);
  });
  return (
    <div ref={list} className="pour-list">
      {queue?.length === 0 && <p className="pour-empty">The queue is empty</p>}
      {queue && queue.length > 0 && (
        // One list: a row that changes its group stays the same element, with
        // its focus and its drawing, and the headings move around it.
        <ol role="list">
          {groupQueue(queue, { current, heard }, random).flatMap(
            ({ id, title, rows }) => [
              <li key={id}>
                <h3 className="pour-group">{title}</h3>
              </li>,
              ...rows.map(({ entry, state }) => (
                <QueueRow
                  key={entry.tlid}
                  entry={entry}
                  state={state}
                  wait={waits.get(entry.tlid)}
                />
              )),
            ],
          )}
        </ol>
      )}
    </div>
  );
}
