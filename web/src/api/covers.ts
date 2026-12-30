import * as v from "valibot";

import { apiUrl } from "./url";

/** Longer than the server's limits, so that its own answer wins. */
const TIMEOUT = 20_000;

const answerSchema = v.object({
  covers: v.record(v.string(), v.nullable(v.string())),
});

/**
 * The ID of the cover of each address, or null when it has none. An address that
 * takes longer is left out. At most 10 addresses of at most 2000 characters.
 */
export async function findCovers(
  uris: string[],
): Promise<Record<string, string | null>> {
  const response = await fetch(apiUrl("covers"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ uris }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) throw new Error(`covers: ${String(response.status)}`);
  return v.parse(answerSchema, await response.json()).covers;
}

/** The image of a cover, or null when the server cannot deliver it. */
export async function loadCover(id: string): Promise<Blob | null> {
  const response = await fetch(apiUrl(`cover/${id}`), {
    signal: AbortSignal.timeout(TIMEOUT),
  });
  return response.ok ? response.blob() : null;
}
