/**
 * Whether the search popup is open, and how deep in it the user is. Each step
 * into it is one entry in the browser's history without a new address, so that
 * the back button leads back and the page below stays.
 */
import { useSyncExternalStore } from "react";

import {
  clearSearch,
  openSubject,
  search,
  showSearch,
  type Subject,
} from "./search";

/** When the browser has not gone back after this, the popup closes anyway. */
const GIVE_UP = 500;

const listeners = new Set<() => void>();
/** Going back takes a moment. A second Escape must not leave the page. */
let leaving: number | undefined;

export function searchDepth(): number {
  const state: unknown = window.history.state;
  return typeof state === "object" &&
    state !== null &&
    "search" in state &&
    typeof state.search === "number"
    ? state.search
    : 0;
}

function announce(): void {
  window.clearTimeout(leaving);
  leaving = undefined;
  for (const listener of listeners) listener();
}

window.addEventListener("popstate", announce);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSearchDepth(): number {
  return useSyncExternalStore(subscribe, searchDepth);
}

function push(depth: number): void {
  window.history.pushState({ inApp: true, search: depth }, "");
  announce();
}

export function openSearch(): void {
  // `/` calls this while the popup is open, too.
  if (!searchDepth() && !leaving) {
    showSearch();
    push(1);
  }
}

/** One step deeper; with the popup closed, this opens it. */
export function openInSearch(subject: Subject): void {
  const depth = searchDepth();
  if (leaving) return;
  openSubject(subject, depth);
  push(depth + 1);
}

function goBack(steps: number): void {
  if (leaving || steps < 1) return;
  // If the browser does not go back, close anyway instead of getting stuck.
  leaving = window.setTimeout(() => {
    window.history.replaceState({ inApp: true }, "");
    announce();
  }, GIVE_UP);
  window.history.go(-steps);
}

export function closeSearch(): void {
  goBack(searchDepth());
}

export function backInSearch(): void {
  goBack(Math.min(searchDepth(), 1));
}

/** From an opened album, back to the results first: the history must not stay deeper than the levels. */
export function submitSearch(text: string): void {
  if (!text.trim()) return; // An opened album stays open.
  search(text);
  // With the popup closed there is nothing to go back, but it has to open.
  if (searchDepth()) goBack(searchDepth() - 1);
  else if (!leaving) push(1);
}

/** The cross in the field. */
export function resetSearch(): void {
  clearSearch();
  goBack(searchDepth() - 1);
}
