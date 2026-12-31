/** Listens for the keys of `core/shortcuts.ts`, once for the whole page. */
import { useEffect } from "react";
import { flushSync } from "react-dom";

import { closeDialog, currentDialog, openDialog } from "../core/dialog";
import { say } from "../core/notice";
import { closePage, isPageOpen } from "../core/page";
import { changeVolume, playOrPause, seekBy } from "../core/player";
import { formatTime } from "../core/position";
import type { RowState } from "../core/queue";
import {
  arrangeable,
  pressEntry,
  removeEntry,
  stepMove,
} from "../core/queue-actions";
import { openSearch, searchDepth } from "../core/search-page";
import {
  findShortcut,
  readKey,
  type ShortcutId,
  shortcuts,
} from "../core/shortcuts";
import { store } from "../core/store";

const SEEK = 5_000;
const VOLUME = 5;
/** Between two steps of a held key; some systems repeat 30 times a second. */
const PACE = 100;

/**
 * Whether the focus is where a press put it, or where it came back to since.
 * Only Tab and `pick` take it on from there: other keys, such as those that
 * open and close a dialog, must not turn a clicked button into a chosen one.
 */
let pressing = false;
/**
 * What had the focus by a press, except rows. Kept for each, as `pick` may run
 * before a dialog gives the focus back to the clicked button. Only Tab forgets.
 */
let clicked = new WeakSet<EventTarget>();
/** Whether what has the focus got it by a press, now or before. */
let pressed = false;

const results = () => document.querySelector<HTMLElement>(".search-list");

const queue = () => {
  const heading = document.querySelector("[data-queue-heading]");
  // Pour's queue is hidden in a small window until its page is opened.
  return heading && getComputedStyle(heading).visibility !== "hidden"
    ? heading.closest("section")
    : null;
};

/** The result or song that has the focus itself, and not by a press. */
function picked(): HTMLElement | null {
  const element = document.activeElement as HTMLElement | null;
  return !pressed && element?.matches("[data-pick]") ? element : null;
}

type Find = (row: HTMLElement) => boolean;
const isCurrent: Find = (row) => row.getAttribute("aria-current") === "true";
/** So that going back from an album does not begin at the top again. */
const isInSight: Find = (row) =>
  row.getBoundingClientRect().top >= results()!.getBoundingClientRect().top;

/**
 * Move from the row with the focus, or from inside it, to the next one. Without
 * such a row, go where `first` says.
 */
function pick(list: Element | null, by: 1 | -1, first: Find): void {
  const rows = [...(list?.querySelectorAll<HTMLElement>("[data-pick]") ?? [])];
  const at = rows.findIndex((row) => row.contains(document.activeElement));
  const row =
    at === -1 ? (rows.find(first) ?? rows[0]) : (rows[at + by] ?? rows[at]);
  if (!row) return;
  // Also for the row that has the focus already, which gets no `focusin`.
  pressing = pressed = false;
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest", behavior: "instant" });
}

/** Press a button of the picked result, which then shows what happens. */
function pressIn(row: Element, selector: string): void {
  const button = row.querySelector<HTMLElement>(selector);
  // Random mode cannot promise "next": the button says so, and does nothing.
  if (!button || button.getAttribute("aria-disabled") === "true") return;
  button.click();
  // "Play now" and "Play next" are hidden until the row is unfolded.
  if (button.getClientRects().length === 0) {
    say(button.getAttribute("aria-label") ?? "");
  }
}

/** Show only one type of result, by its place among the filters. */
function showOnly(nth: number): void {
  const filter = document.querySelectorAll<HTMLElement>(
    ".search-popup [data-kind]",
  )[nth];
  if (!filter) return; // An opened album has none.
  filter.click();
  // The picked row may be gone.
  results()?.focus({ preventScroll: true });
}

function move(row: HTMLElement, by: 1 | -1): void {
  const tlid = Number(row.dataset.tlid);
  if (!arrangeable(store.getState()).includes(tlid)) return;
  // At once, so that the row can be brought into view where it now is.
  flushSync(() => {
    stepMove(tlid, by);
  });
  const ids = arrangeable(store.getState());
  say(`${String(ids.indexOf(tlid) + 1)} of ${String(ids.length)}`);
  row.scrollIntoView({ block: "nearest", behavior: "instant" });
}

/** `nth` is the key's place among the keys of the shortcut. */
const run: Record<ShortcutId, (nth: number) => void> = {
  play: () => {
    const playing = store.getState().player?.playback.state === "playing";
    if (playOrPause()) say(playing ? "Pause" : "Play");
  },
  seek: (nth) => {
    const position = seekBy(nth ? SEEK : -SEEK);
    if (position !== null) say(formatTime(position));
  },
  volume: (nth) => {
    const volume = changeVolume(nth ? VOLUME : -VOLUME);
    if (volume !== null) say(`Volume ${String(volume)}`);
  },
  find: () => {
    openSearch();
    // Open already: back into its field.
    const field = document.querySelector<HTMLInputElement>(
      ".search-popup input",
    );
    field?.focus();
    field?.select();
  },
  close: closePage,
  help: () => {
    if (currentDialog()?.kind === "shortcuts") closeDialog();
    else openDialog({ kind: "shortcuts" });
  },
  pickResult: (nth) => {
    pick(results(), nth ? -1 : 1, isInSight);
  },
  addEnd: () => {
    pressIn(picked()!, '[data-place="end"], [data-enter]');
  },
  addNext: () => {
    pressIn(picked()!, '[data-place="next"]');
  },
  addNow: () => {
    pressIn(picked()!, '[data-place="now"]');
  },
  filter: showOnly,
  pickSong: (nth) => {
    pick(queue(), nth ? -1 : 1, isCurrent);
  },
  playSong: () => {
    const { tlid, state } = picked()!.dataset;
    pressEntry(Number(tlid), state as RowState);
  },
  removeSong: () => {
    removeEntry(Number(picked()!.dataset.tlid));
  },
  moveSong: (nth) => {
    move(picked()!, nth ? 1 : -1);
  },
};

/** Whether the control with the focus needs this key itself. */
function isOwn(event: KeyboardEvent, key: string): boolean {
  const element = event.target as Element;
  if (element.matches('input[type="range"]')) {
    return key.startsWith("Arrow") && !pressed;
  }
  if (element.matches("button")) {
    // After a click with the mouse, Space is meant for the player.
    return key.endsWith("Enter") || (key === "Space" && !pressed);
  }
  if (element.matches("a")) return key.endsWith("Enter");
  if (!element.matches("input, textarea, select")) return false;
  // Typing. Only the search field gives a key away: down to its results.
  const down = key === "ArrowDown" && element.closest(".search-popup");
  return !down || event.isComposing || event.keyCode === 229;
}

let steppedAt = 0;

function handleKey(event: KeyboardEvent): void {
  const key = readKey(event);
  if (event.defaultPrevented || isOwn(event, key)) return;
  const id = findShortcut(key, [
    "everywhere",
    searchDepth() ? "search" : "queue",
  ]);
  if (!id) return;
  const { always, picked: needsPick, repeats, keys } = shortcuts[id];
  if (currentDialog() && !always) return;
  if (needsPick && !picked()) return;
  // Dialogs and the popup close by themselves.
  if (id === "close" && (searchDepth() || !isPageOpen())) return;
  event.preventDefault();
  if (event.repeat && (!repeats || event.timeStamp - steppedAt < PACE)) return;
  steppedAt = event.timeStamp;
  run[id](keys.indexOf(key));
}

function handleTab(event: KeyboardEvent): void {
  if (event.key !== "Tab") return;
  pressing = false;
  clicked = new WeakSet();
}

function handleFocus({ target }: FocusEvent): void {
  if (pressing && !(target as Element).matches("[data-pick]")) {
    clicked.add(target!);
  }
  pressed = pressing || clicked.has(target!);
}

export function useShortcuts(): void {
  useEffect(() => {
    pressing = pressed = false;
    clicked = new WeakSet();
    const abort = new AbortController();
    const { signal } = abort;
    const early = { capture: true, signal };
    window.addEventListener("pointerdown", () => (pressing = true), early);
    window.addEventListener("keydown", handleTab, early);
    window.addEventListener("focusin", handleFocus, { signal });
    window.addEventListener("keydown", handleKey, { signal });
    return () => {
      abort.abort();
    };
  }, []);
}
