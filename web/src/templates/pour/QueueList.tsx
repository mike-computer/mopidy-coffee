/** The entries, in groups that say what was played and what comes next. */
import { useRef } from "react";

import { useShowCurrent } from "../../core/page";
import { useQueue, useShownGroups } from "../../core/queue";
import { useWaits, Waits } from "../../core/waits";
import { ClearPlayedButton, FoldButton } from "../../shared/QueueControls";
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
  const groups = useShownGroups();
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
        <Waits value={waits}>
          <ol role="list">
            {groups?.flatMap((group) => {
              const { id, title, rows, total, long } = group;
              return [
                <li key={id} className="pour-head">
                  <h3>{title}</h3>
                  {id === "next" && (
                    <span className="pour-count">
                      {total === 1 ? "1 song" : `${String(total)} songs`}
                    </span>
                  )}
                  {id === "played" && (
                    <div className="pour-folds">
                      <FoldButton group={group} className="pour-tool" />
                      <ClearPlayedButton className="pour-tool" />
                    </div>
                  )}
                </li>,
                ...rows.map(({ entry, state }) => (
                  <QueueRow key={entry.tlid} entry={entry} state={state} />
                )),
                id !== "played" && long && (
                  <li key={`${id}-more`} className="pour-more">
                    <FoldButton group={group} className="pour-tool" />
                  </li>
                ),
              ];
            })}
          </ol>
        </Waits>
      )}
    </div>
  );
}
