/** Listens for the keys of `core/shortcuts.ts`, once for the whole page. */
import { useEffect } from "react";

import { currentDialog } from "../core/dialog";
import { say } from "../core/notice";
import { closePage, isPageOpen } from "../core/page";
import { changeVolume, playOrPause, seekBy } from "../core/player";
import { formatTime } from "../core/position";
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
 * Only Tab takes it on from there: other keys, such as those that open and
 * close a dialog, must not turn a clicked button into a chosen one.
 */
let pressing = false;
/** The same, as it was when the focus last moved. */
let pressed = false;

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
  const { always, repeats, keys } = shortcuts[id];
  if (currentDialog() && !always) return;
  // Dialogs and the popup close by themselves.
  if (id === "close" && (searchDepth() || !isPageOpen())) return;
  event.preventDefault();
  if (event.repeat && (!repeats || event.timeStamp - steppedAt < PACE)) return;
  steppedAt = event.timeStamp;
  run[id](keys.indexOf(key));
}

function handleTab(event: KeyboardEvent): void {
  if (event.key === "Tab") pressing = false;
}

export function useShortcuts(): void {
  useEffect(() => {
    pressing = pressed = false;
    const abort = new AbortController();
    const { signal } = abort;
    const early = { capture: true, signal };
    window.addEventListener("pointerdown", () => (pressing = true), early);
    window.addEventListener("keydown", handleTab, early);
    window.addEventListener("focusin", () => (pressed = pressing), { signal });
    window.addEventListener("keydown", handleKey, { signal });
    return () => {
      abort.abort();
    };
  }, []);
}
