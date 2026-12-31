/**
 * Every keyboard shortcut: its keys, where it works and what it does, in words.
 * The only place that knows keys: `shared/use-shortcuts.ts` listens for them,
 * the help and the tooltips show them.
 */
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { addsPlayedAgain, type Jump, offeredJumps } from "./jumps";

export type Group = "everywhere" | "search" | "queue";

type Shortcut = {
  group: Group;
  does: string;
  /** As `readKey` names them. */
  keys: readonly string[];
  /** Works also while a small dialog is open. */
  always?: true;
  /** Goes on while the key is held. */
  repeats?: true;
  /** Only for the result or song that was reached with the keys. */
  picked?: true;
  /** Only while the server offers it. */
  jump?: Jump;
};

const list = {
  play: {
    group: "everywhere",
    does: "Play or pause",
    keys: ["Space"],
    always: true,
  },
  seek: {
    group: "everywhere",
    does: "5 seconds back or forward",
    keys: ["ArrowLeft", "ArrowRight"],
    always: true,
    repeats: true,
  },
  volume: {
    group: "everywhere",
    does: "Quieter or louder",
    keys: ["-", "+"],
    always: true,
    repeats: true,
  },
  find: { group: "everywhere", does: "Search", keys: ["/"] },
  close: { group: "everywhere", does: "Close or go back", keys: ["Escape"] },
  help: {
    group: "everywhere",
    does: "Show or hide this help",
    keys: ["?"],
    always: true,
  },
  pickResult: {
    group: "search",
    does: "Move through the results",
    keys: ["ArrowDown", "ArrowUp"],
    repeats: true,
  },
  addEnd: {
    group: "search",
    does: "Add to the queue, or open an artist, album, folder or playlist",
    keys: ["Enter"],
    picked: true,
  },
  addNext: {
    group: "search",
    does: "Play next",
    keys: ["Shift+Enter"],
    picked: true,
    jump: "next",
  },
  addNow: {
    group: "search",
    does: "Play now",
    keys: ["Mod+Enter"],
    picked: true,
    jump: "now",
  },
  filter: {
    group: "search",
    does: "All, songs, artists or albums",
    keys: ["1", "2", "3", "4"],
  },
  pickSong: {
    group: "queue",
    does: "Move through the songs",
    keys: ["ArrowDown", "ArrowUp"],
    repeats: true,
  },
  playSong: {
    group: "queue",
    get does() {
      return addsPlayedAgain()
        ? "Play the song, or add a played one again"
        : "Play the song";
    },
    keys: ["Enter"],
    picked: true,
  },
  removeSong: {
    group: "queue",
    does: "Remove the song",
    keys: ["Delete"],
    picked: true,
  },
  moveSong: {
    group: "queue",
    does: "Move the song up or down",
    keys: ["Alt+ArrowUp", "Alt+ArrowDown"],
    picked: true,
  },
} satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof list;

export const shortcuts: Record<ShortcutId, Shortcut> = list;

const ids = Object.keys(list) as ShortcutId[];

export const shortcutsOf = (group: Group) =>
  ids.filter((id) => {
    const { group: own, jump } = shortcuts[id];
    return own === group && (!jump || offeredJumps().includes(jump));
  });

/** Whether it is made of signs or digits, which can be turned off. */
export const isSign = (id: ShortcutId) => shortcuts[id].keys[0]!.length === 1;

export function findShortcut(key: string, groups: Group[]) {
  return ids.find((id) => {
    const { group, keys } = shortcuts[id];
    return (
      groups.includes(group) &&
      keys.includes(key) &&
      (signsStore.getState().on || !isSign(id))
    );
  });
}

/** What the keys of a US keyboard type, without and with Shift. */
const places: Record<string, string> = { Slash: "/?", Equal: "=+", Minus: "-" };

/** For a key whose character an input method or another alphabet hides. */
const fromPlace = ({ code, shiftKey }: KeyboardEvent) =>
  code === "Space"
    ? " "
    : (/^Digit(.)$/.exec(code)?.[1] ?? places[code]?.[shiftKey ? 1 : 0] ?? "");

/** The key by the name that the list uses, such as `+` or `Shift+Enter`. */
export function readKey(event: KeyboardEvent): string {
  let { key } = event;
  // A letter such as "ß" stands where a US keyboard has a sign, and is none.
  const letter =
    /^\p{Script=Latin}$/u.test(key) && !event.code.startsWith("Digit");
  if (/^(Process|Dead|Unidentified|[^ -~])$/.test(key) && !letter) {
    key = fromPlace(event);
  }
  if (key === " ") key = "Space";
  if (key === "=") key = "+"; // The same key, without Shift.
  if (key === "Backspace") key = "Delete"; // "Delete" on a Mac's keyboard.
  let name = key;
  // Of a sign, Shift is only the way to type it.
  if (event.shiftKey && key.length > 1) name = `Shift+${name}`;
  if (event.altKey) name = `Alt+${name}`;
  if (event.ctrlKey || event.metaKey) name = `Mod+${name}`;
  return name;
}

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
const caps: Record<string, string> = {
  ArrowRight: "Right",
  ArrowLeft: "Left",
  ArrowUp: "Up",
  ArrowDown: "Down",
  Escape: "Esc",
  Mod: isMac ? "Cmd" : "Ctrl",
  Alt: isMac ? "Option" : "Alt",
};

/** The words on the keys to press together. */
export const capsOf = (key: string): string[] =>
  key === "+" ? [key] : key.split("+").map((part) => caps[part] ?? part);

const KEY = "mopidy-coffee.sign-keys";

function remembered(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true; // The browser refuses storage.
  }
}

const signsStore = createStore(() => ({ on: remembered() }));

export const useSigns = () => useStore(signsStore, ({ on }) => on);

export function setSigns(on: boolean): void {
  signsStore.setState({ on });
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Then the choice lasts as long as the page.
  }
}

/** A mouse or trackpad: such a device has a keyboard, and shows tooltips. */
const KEYBOARD = "(any-hover: hover) and (any-pointer: fine)";

/**
 * Makes the `title` of a control that a shortcut stands for, or for one of the
 * shortcut's keys. Undefined on a device without a keyboard.
 */
export function useTooltip() {
  const signs = useSigns();
  const shown = window.matchMedia(KEYBOARD).matches;
  return (id: ShortcutId, text: string, nth?: number): string | undefined => {
    if (!shown || (isSign(id) && !signs)) return undefined;
    const { keys } = shortcuts[id];
    const named = nth === undefined ? keys : [keys[nth]!];
    return `${text} (${named.map((key) => capsOf(key).join("+")).join(", ")})`;
  };
}
