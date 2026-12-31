/** Adding to the queue: what each button does, and what it shows. */
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { runCommand, useCommand } from "./commands";
import { type Place as QueuePlace, splitQueue } from "./queue";
import { type Entry, store, useAppState } from "./store";

export type Place = "now" | "next" | "end";

/** How long a button shows that it has added. */
const SHOWN = 2_000;

/** A slow double press must not add twice. */
const AGAIN = 500;

const said: Record<Place, (title: string) => string> = {
  now: (title) => `Playing ${title}`,
  next: (title) => `Playing next: ${title}`,
  end: (title) => `Added to the queue: ${title}`,
};

const addedStore = createStore<{
  /** What a screen reader is told. */
  text: string;
  /** The commands that have just succeeded. */
  done: Record<string, true>;
}>(() => ({ text: "", done: {} }));

const timers = new Map<string, number>();
/** The command that was pressed last, while it has not been answered. */
let last: Promise<unknown> | undefined;
/** When each command succeeded last. */
const succeeded = new Map<string, number>();

/** Whether this command has succeeded a moment ago: a double press. */
export function isTwice(name: string): boolean {
  const at = succeeded.get(name);
  return at !== undefined && performance.now() - at < AGAIN;
}

export function noteSuccess(name: string): void {
  succeeded.set(name, performance.now());
}

/** For tests, which press the same buttons one after another. */
export function forgetAdded(): void {
  succeeded.clear();
}

/** What a URI names whose songs are added, where it is not a thing to open. */
export type ListKind = "folder" | "playlist";

type Added = {
  uri: string;
  title: string;
  place: Place;
  list: ListKind | undefined;
};

function add({ uri, title, place, list }: Added): void {
  const name = `add ${place} ${uri}`;
  if (store.getState().commands[name]?.status === "pending") return;
  if (isTwice(name)) return;
  // Emptied, so that the same text is announced again.
  addedStore.setState({ text: "" });
  // One after another, so that the server gets them in the order of the presses.
  const body = { uri, at: place, ...(list && { [list]: true }) };
  const done = runCommand(name, "queue/add", body, last);
  last = done;
  void done.then((ok) => {
    if (last === done) last = undefined;
    if (ok) remember(name, said[place](title));
  });
}

function remember(name: string, text: string): void {
  noteSuccess(name);
  addedStore.setState(({ done }) => ({
    text,
    done: { ...done, [name]: true },
  }));
  window.clearTimeout(timers.get(name));
  timers.set(
    name,
    window.setTimeout(() => {
      addedStore.setState(({ done }) => {
        const rest = { ...done };
        delete rest[name];
        return { done: rest };
      });
    }, SHOWN),
  );
}

/**
 * With `list`, the songs of the stored playlist that `uri` names, or those
 * directly in that folder.
 */
export function useAdd(
  uri: string,
  title: string,
  place: Place,
  list?: ListKind,
) {
  const name = `add ${place} ${uri}`;
  const pending = useCommand(name)?.status === "pending";
  const added = useStore(addedStore, ({ done }) => done[name] ?? false);
  // Mopidy shuffles again after every change, so "next" cannot be promised.
  const disabled = useAppState(
    ({ player }) => place === "next" && player?.options.random === true,
  );
  return {
    pending,
    added,
    disabled,
    onPress: () => {
      if (!disabled) add({ uri, title, place, list });
    },
  };
}

export function useAddedText(): string {
  return useStore(addedStore, ({ text }) => text);
}

/** The URIs of the songs that are playing or still to come. */
export function queuedUris(
  queue: Entry[],
  place: QueuePlace,
  random: boolean,
): Set<string> {
  const split = splitQueue(queue, place, random);
  const entries = split.ordered
    ? [...(split.current ? [split.current] : []), ...split.next]
    : split.entries;
  return new Set(entries.map(({ uri }) => uri));
}
