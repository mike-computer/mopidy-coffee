/** The entries along the route, in their groups, and the end of the line. */
import { useRef } from "react";

import { useShowCurrent } from "../../core/page";
import { useQueue, useShownGroups } from "../../core/queue";
import { useAppState } from "../../core/store";
import { useWaits, Waits } from "../../core/waits";
import { ClearPlayedButton, FoldButton } from "../../shared/QueueControls";
import { QueueRow } from "./QueueRow";
import { Buffer, Passing, Through } from "./route";
import { sourceOf } from "./sources";

/**
 * Show the current entry. Where the queue scrolls by itself, only its list
 * moves. Where it is a part of the page, the page moves when the queue is
 * opened: to the entry, below the heading that names it, or to the head of the
 * queue when nothing stands above it.
 */
function showCurrent(list: HTMLElement, opened: boolean): void {
  const row =
    list.querySelector('[aria-current="true"]') ??
    // After the last song, what was added since.
    list.querySelector('[data-state="played"] ~ [data-state="next"]');
  if (row) {
    list.scrollTop +=
      row.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }
  if (!opened) return;
  let target: HTMLElement = list.closest("section")!;
  if (row) {
    const above = row.previousElementSibling as HTMLElement;
    if (above.hasAttribute("data-tlid")) target = row as HTMLElement;
    else if (above.previousElementSibling) target = above;
  }
  // A heading that only readers get takes no room: then the entry itself.
  const shown = target.offsetHeight > 1 ? target : (row as HTMLElement);
  shown.scrollIntoView({ block: "start", behavior: "instant" });
}

export function QueueList() {
  const queue = useQueue();
  const playing = useAppState(({ player }) =>
    Boolean(player?.playback.current),
  );
  const groups = useShownGroups();
  const waits = useWaits(queue);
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
          {/* One list: a row that changes its group stays the same element,
              with its focus, and the headings move around it. */}
          <Waits value={waits}>
            <ol role="list">
              {groups?.flatMap((group) => {
                const { id, title, rows, cut, long } = group;
                const first = index.get(rows[0]!.entry.tlid)!;
                const last = first + rows.length - 1;
                // Shown where it parts what plays, or what was added after the
                // last song, from the entries above it.
                const shown =
                  first > 0 && (id === "now" || (id === "next" && !playing));
                const more = id !== "played" && long;
                return [
                  id === "played" ? (
                    <li key={id} className="line-played">
                      {cut.before && <Passing line={lines[first]!} />}
                      <h3>{title}</h3>
                      <FoldButton group={group} className="line-tool" />
                      <ClearPlayedButton className="line-tool" />
                    </li>
                  ) : (
                    <li key={id} className="line-head">
                      <h3 className={shown ? "line-group" : "sr-only"}>
                        {shown && (
                          <Through
                            before={lines[first - 1]!}
                            line={lines[first]!}
                          />
                        )}
                        {title}
                      </h3>
                    </li>
                  ),
                  ...rows.map(({ entry, state }) => {
                    const at = index.get(entry.tlid)!;
                    // Beside hidden songs, and at the button, it runs straight.
                    const before = at === first && cut.before ? at : at - 1;
                    const after = at === last && more ? at : at + 1;
                    return (
                      <QueueRow
                        key={entry.tlid}
                        entry={entry}
                        state={state}
                        before={lines[before] ?? null}
                        after={lines[after] ?? null}
                        headed={shown && at === first}
                      />
                    );
                  }),
                  more && (
                    <li key={`${id}-more`} className="line-more">
                      <Passing line={lines[last]!} />
                      <FoldButton group={group} className="line-tool" />
                    </li>
                  ),
                ];
              })}
            </ol>
          </Waits>
          {/* Not while songs are hidden behind the button above. */}
          {!groups?.at(-1)?.cut.after && (
            <div className="line-end">
              <Buffer line={lines.at(-1)!} />
              <p>End of the queue</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
