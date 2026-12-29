/**
 * The page is named in the address's hash, so that the browser's back button
 * closes it and no router is needed. A plain link opens it.
 */
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useSyncExternalStore,
} from "react";

import { useAppState } from "./store";

const read = () => window.location.hash.replace(/^#\/?/, "");

/** Whether this history entry was made inside the app, so that back stays in it. */
function isMarked(): boolean {
  // Missing after a hash change: null in browsers, undefined in jsdom.
  const state: unknown = window.history.state;
  return typeof state === "object" && state !== null && "inApp" in state;
}

function subscribe(onChange: () => void): () => void {
  const listener = () => {
    if (read() && !isMarked()) {
      window.history.replaceState({ inApp: true }, "");
    }
    onChange();
  };
  window.addEventListener("hashchange", listener);
  return () => {
    window.removeEventListener("hashchange", listener);
  };
}

/** `""` for the player, or the name of the open page, such as `"queue"`. */
export function usePage(): string {
  return useSyncExternalStore(subscribe, read);
}

export function closePage(): void {
  if (isMarked()) window.history.back();
  else window.location.replace("#/");
}

/**
 * Move the focus with a queue that has its own address: to its heading when it
 * opens, and back to the control that opened it when it closes.
 */
export function useQueueFocus(
  heading: RefObject<HTMLElement | null>,
  opener: RefObject<HTMLElement | null>,
): void {
  const open = usePage() === "queue";
  const wasOpen = useRef(false);
  useEffect(() => {
    // Without scrolling: the queue may have scrolled to the current song.
    if (open) heading.current?.focus({ preventScroll: true });
    else if (wasOpen.current) opener.current?.focus();
    wasOpen.current = open;
  }, [open, heading, opener]);
}

/**
 * Say when to show the current song of a long queue: once when the player's
 * state first arrives, for a queue that is always shown, and once each time the
 * queue is opened. Never otherwise, so that the list stays where someone reads.
 */
export function useShowCurrent(show: (opened: boolean) => void): void {
  const open = usePage() === "queue";
  const known = useAppState(({ player }) => player !== null);
  const arrived = useRef(false);
  const wasOpen = useRef(false);
  const run = useEffectEvent(show);
  useEffect(() => {
    if (!open) wasOpen.current = false;
    if (!known || (arrived.current && (!open || wasOpen.current))) return;
    arrived.current = true;
    wasOpen.current = open;
    run(open);
  }, [open, known]);
}
