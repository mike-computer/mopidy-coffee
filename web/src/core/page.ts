/**
 * The page is named in the address's hash, so that the browser's back button
 * closes it and no router is needed. A plain link opens it.
 */
import { useSyncExternalStore } from "react";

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
