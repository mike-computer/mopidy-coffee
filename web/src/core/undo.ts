/** The user's own steps on the queue, and the offer to undo the last one. */
import type { Answer } from "../api/commands";
import { sendCommand } from "./commands";
import { type Step, store, useAppState } from "./store";

/** How long the offer stays after the last step. */
const OFFER = 20_000;

let timer: number | undefined;
let held = false;
/** How many places for messages show something else instead. */
let hiding = 0;

/** Send a command and, if it made a step, offer to undo it. */
export async function runStep(
  name: string,
  path: string,
  body: Record<string, unknown>,
  text: string,
  moved?: number,
): Promise<Answer> {
  const answer = await sendCommand(name, path, body);
  if (answer.undo !== null) offer({ undo: answer.undo, text, moved });
  return answer;
}

export async function undo(): Promise<void> {
  const { steps, commands } = store.getState();
  const step = steps.at(-1);
  if (!step || commands.undo?.status === "pending") return;
  const { moved } = step;
  if (moved !== undefined) {
    // Otherwise they would hide for up to a second that the song goes back.
    store.setState(({ moves }) => ({
      moves: moves.filter(({ tlid }) => tlid !== moved),
    }));
  }
  const { result } = await sendCommand("undo", "queue/undo", {
    undo: step.undo,
  });
  if (result === "not-done" || result === "uncertain") {
    // The server may still have the step: a cleared queue must not be lost to
    // a moment without a connection. If it was undone after all, it says so.
    count();
    return;
  }
  // Also after it was refused, which is explained: it would only be again.
  store.setState(({ steps }) => ({
    steps: steps.filter((other) => other !== step),
  }));
}

/** While held, because the user is at it, the offer does not end. */
export function holdOffer(hold: boolean): void {
  if (held === hold) return;
  held = hold;
  count();
}

/** A message stands in its place: the offer waits. Returns how to end that. */
export function hideOffer(): () => void {
  hiding += 1;
  count();
  return () => {
    hiding -= 1;
    count();
  };
}

/** The step that is offered to be undone. */
export function useOffer(): Step | undefined {
  return useAppState(({ steps }) => steps.at(-1));
}

function offer(step: Step): void {
  const { steps } = store.getState();
  // A second move of one entry adds no step: the first knows where it was.
  if (step.moved === undefined || steps.at(-1)?.moved !== step.moved) {
    store.setState({ steps: [...steps, step] });
  }
  count();
}

function count(): void {
  window.clearTimeout(timer);
  if (held || hiding > 0) return;
  timer = window.setTimeout(() => {
    store.setState({ steps: [] });
  }, OFFER);
}
