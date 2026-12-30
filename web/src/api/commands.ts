import * as v from "valibot";

import { apiUrl } from "./url";

/** Longer than the server's 15 s, so that its more precise answer wins. */
const TIMEOUT = 20_000;

/**
 * - `failed`: the server refused it, or Mopidy did.
 * - `not-done`: Mopidy was busy and never got it.
 * - `uncertain`: it may have happened, or may still happen.
 * - `taken`: something of that name exists, so nothing was changed.
 */
type CommandResult = "done" | "failed" | "not-done" | "uncertain" | "taken";

export type Answer = {
  result: CommandResult;
  /** The name of the step, if the command made one that can be undone. */
  undo: string | null;
};

const timeoutSchema = v.object({ sent: v.boolean() });
const stepSchema = v.object({ undo: v.string() });

const ended = (result: CommandResult): Answer => ({ result, undo: null });

/** Never rejects. */
export async function postCommand(
  path: string,
  body: Record<string, unknown>,
): Promise<Answer> {
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort();
  }, TIMEOUT);
  try {
    const response = await fetch(apiUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: abort.signal,
    });
    if (response.status === 200) {
      // Done, whatever the body says.
      const step = await response.text().then(readStep, () => null);
      return { result: "done", undo: step };
    }
    if (response.ok) return ended("done");
    if (response.status === 409) return ended("taken");
    if (response.status !== 504) return ended("failed");
    return ended(readTimeout(await response.text()));
  } catch {
    return ended("uncertain");
  } finally {
    clearTimeout(timer);
  }
}

function readStep(text: string): string | null {
  const parser = v.pipe(v.string(), v.parseJson(), stepSchema);
  const result = v.safeParse(parser, text);
  return result.success ? result.output.undo : null;
}

function readTimeout(text: string): CommandResult {
  const parser = v.pipe(v.string(), v.parseJson(), timeoutSchema);
  const result = v.safeParse(parser, text);
  // Without `sent` it does not come from our server.
  if (!result.success) return "failed";
  return result.output.sent ? "uncertain" : "not-done";
}
