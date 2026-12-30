/**
 * The covers that the page holds, and which to load next: those of the current
 * song and the one after it, then those on the screen. Never more than one
 * request at a time, so that a command always finds a free connection.
 */
import { useCallback } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { findCovers, loadCover } from "../api/covers";
import { type Cover, prepare } from "./image";
import { splitQueue } from "./queue";
import { store, useAppState } from "./store";

/** As many as the server takes in one request, and as long an address. */
const BATCH = 10;
const MAX_URI = 2000;
const AGAIN_AFTER = 5_000;
const MOST_HELD = 300;

/** By address; null for one without a cover, and none for one not loaded. */
export const covers = createStore<Record<string, Cover | null>>(() => ({}));

/** The current song and the one after it. */
let first: string[] = [];
/** How often each address is in sight, in the order of appearance. */
const shown = new Map<string, number>();
const ids = new Map<string, string>();
/** Not asked for until their time has come. */
const later = new Set<string>();
const watched = new Map<Element, { uri: string; inSight: boolean }>();
let observer: IntersectionObserver | null = null;
let working = false;

/** One of them in a request would turn all of it into an error. */
const isAddress = (uri: string) => uri.length > 0 && uri.length <= MAX_URI;

function mark(element: Element, inSight: boolean): void {
  const item = watched.get(element);
  if (!item || item.inSight === inSight) return;
  item.inSight = inSight;
  const count = (shown.get(item.uri) ?? 0) + (inSight ? 1 : -1);
  if (count) shown.set(item.uri, count);
  else shown.delete(item.uri);
}

function see(entries: IntersectionObserverEntry[]): void {
  for (const { target, isIntersecting } of entries) {
    mark(target, isIntersecting);
  }
  void work();
}

function watch(element: Element, uri: string): () => void {
  const watcher = (observer ??= new IntersectionObserver(see));
  watched.set(element, { uri, inSight: false });
  watcher.observe(element);
  return () => {
    watcher.unobserve(element);
    mark(element, false);
    watched.delete(element);
  };
}

function wanted(): string[] {
  const known = covers.getState();
  return [...new Set([...first, ...shown.keys()])].filter(
    (uri) => !Object.hasOwn(known, uri) && !later.has(uri),
  );
}

function keep(uri: string, cover: Cover | null): void {
  const known = { ...covers.getState(), [uri]: cover };
  let excess = Object.keys(known).length - MOST_HELD;
  // The oldest first.
  for (const [other, held] of Object.entries(known)) {
    if (excess <= 0) break;
    if (other === uri || shown.has(other) || first.includes(other)) continue;
    if (held) URL.revokeObjectURL(held.url);
    delete known[other];
    excess -= 1;
  }
  covers.setState(known, true);
}

function putOff(uris: string[]): void {
  for (const uri of uris) later.add(uri);
  setTimeout(() => {
    for (const uri of uris) later.delete(uri);
    void work();
  }, AGAIN_AFTER);
}

async function ask(uris: string[]): Promise<void> {
  const answer = await findCovers(uris);
  const leftOut: string[] = [];
  for (const uri of uris) {
    const id = answer[uri];
    if (id === undefined) leftOut.push(uri);
    else if (id === null) keep(uri, null);
    else ids.set(uri, id);
  }
  if (leftOut.length > 0) putOff(leftOut);
}

async function work(): Promise<void> {
  if (working) return;
  working = true;
  // Decided anew before each request, as the screen may have changed.
  for (let uris = wanted(); uris.length > 0; uris = wanted()) {
    const [uri] = uris as [string];
    const id = ids.get(uri);
    try {
      if (id) {
        const file = await loadCover(id);
        keep(uri, file && (await prepare(file).catch(() => null)));
      } else {
        await ask(uris.filter((other) => !ids.has(other)).slice(0, BATCH));
      }
    } catch {
      putOff(uris); // No connection.
    }
  }
  working = false;
}

/** Keeps the current song and the next one first. Call once, at the start. */
export function startCovers(): () => void {
  const update = () => {
    const { player } = store.getState();
    if (!player) return;
    const { playback, queue, options } = player;
    const split = splitQueue(queue, playback.current, options.random);
    const songs = [playback.current, split.ordered ? split.next[0] : undefined];
    first = songs.flatMap((song) =>
      song && isAddress(song.uri) ? [song.uri] : [],
    );
    void work();
  };
  update();
  return store.subscribe((state, before) => {
    if (state.player !== before.player) update();
  });
}

/**
 * The cover of an address, once it is loaded. It is loaded while the element
 * that has `ref` is in sight.
 */
export function useCover(uri: string): {
  ref: (element: Element | null) => (() => void) | undefined;
  cover: Cover | null;
} {
  const cover = useStore(covers, (known) => known[uri] ?? null);
  const ref = useCallback(
    (element: Element | null) =>
      element && isAddress(uri) ? watch(element, uri) : undefined,
    [uri],
  );
  return { ref, cover };
}

/** The cover of the current song, once it is loaded. */
export function useCurrentCover(): Cover | null {
  const uri = useAppState(({ player }) => player?.playback.current?.uri);
  return useStore(covers, (known) => (uri ? (known[uri] ?? null) : null));
}
