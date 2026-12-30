import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { dismissCommand } from "./commands";
import { type CommandState, store, useAppState } from "./store";

type Failure = Extract<CommandState, { status: "failed" }>;

const texts: Record<Failure["reason"], string> = {
  failed: "That did not work. Try again.",
  "not-done": "Mopidy could not do that.",
  uncertain: "No answer from Mopidy. It may still happen.",
};

/** What to say about the newest failed command, if one failed. */
export function useNotice(): string | null {
  return useAppState(({ commands }) => {
    const failure = Object.values(commands).findLast(
      (command): command is Failure => command.status === "failed",
    );
    return failure ? texts[failure.reason] : null;
  });
}

/** Forget all failed commands, so that no older one takes its place. */
export function dismissNotice(): void {
  Object.keys(store.getState().commands).forEach(dismissCommand);
}

/** How long the page says what a key did. */
const SAID = 1_500;

const saidStore = createStore<{ text: string | null }>(() => ({ text: null }));
let timer: number | undefined;

/** Say what a key did, as its control may be out of sight. */
export function say(text: string): void {
  window.clearTimeout(timer);
  saidStore.setState({ text });
  timer = window.setTimeout(() => {
    saidStore.setState({ text: null });
  }, SAID);
}

/** For tests, so that no text of one of them is shown in the next. */
export function forgetSaid(): void {
  window.clearTimeout(timer);
  saidStore.setState({ text: null });
}

export const useSaid = () => useStore(saidStore, ({ text }) => text);
