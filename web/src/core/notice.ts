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
