import * as v from "valibot";

import { apiUrl } from "./url";

/** Longer than the server's 15 s, so that its more precise answer wins. */
const TIMEOUT = 20_000;

/**
 * - `failed`: the server refused it, or Mopidy did.
 * - `not-done`: Mopidy was busy and never got it.
 * - `uncertain`: it may have happened, or may still happen.
 */
export type CommandResult = "done" | "failed" | "not-done" | "uncertain";

const timeoutSchema = v.object({ sent: v.boolean() });

/** Never rejects. */
export async function postCommand(
  path: string,
  body: Record<string, unknown>,
): Promise<CommandResult> {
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
    if (response.ok) return "done";
    if (response.status !== 504) return "failed";
    return readTimeout(await response.text());
  } catch {
    return "uncertain";
  } finally {
    clearTimeout(timer);
  }
}

function readTimeout(text: string): CommandResult {
  const parser = v.pipe(v.string(), v.parseJson(), timeoutSchema);
  const result = v.safeParse(parser, text);
  // Without `sent` it does not come from our server.
  if (!result.success) return "failed";
  return result.output.sent ? "uncertain" : "not-done";
}
