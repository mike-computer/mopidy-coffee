import { type Answer, postCommand } from "../api/commands";
import { type CommandState, store, useAppState } from "./store";

/**
 * Send a command and track it under a name chosen by its control.
 *
 * Only the latest command of a name counts. It is sent only when `turn` has
 * settled, and is pending until then. Never rejects.
 */
export async function sendCommand(
  name: string,
  path: string,
  body: Record<string, unknown> = {},
  turn?: Promise<unknown>,
): Promise<Answer> {
  const pending: CommandState = { status: "pending" };
  setCommand(name, pending);
  if (turn) await turn;
  const answer = await postCommand(path, body);
  const { result } = answer;
  if (store.getState().commands[name] === pending) {
    // The control that sent it says that the name is taken.
    setCommand(
      name,
      result === "done" || result === "taken"
        ? undefined
        : { status: "failed", reason: result },
    );
  }
  return answer;
}

/** Like `sendCommand`; resolves to whether this command succeeded. */
export async function runCommand(
  name: string,
  path: string,
  body?: Record<string, unknown>,
  turn?: Promise<unknown>,
): Promise<boolean> {
  return (await sendCommand(name, path, body, turn)).result === "done";
}

/** Forget a failure. A pending command stays. */
export function dismissCommand(name: string): void {
  if (store.getState().commands[name]?.status === "failed") {
    setCommand(name, undefined);
  }
}

/** Undefined when the last command succeeded, or none was sent. */
export function useCommand(name: string): CommandState | undefined {
  return useAppState(({ commands }) => commands[name]);
}

function setCommand(name: string, command: CommandState | undefined): void {
  const commands = { ...store.getState().commands };
  // Removed first, so that the keys are in the order of the latest change.
  delete commands[name];
  if (command) commands[name] = command;
  store.setState({ commands });
}
