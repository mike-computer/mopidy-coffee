/**
 * `api/search` and `api/open`, which answer as a stream of lines.
 * `search_api.py` and `results.py` are the other half.
 */
import * as v from "valibot";

import { apiUrl } from "./url";

/** Longer than the server's limit of 20 s for a source. */
const SILENCE = 30_000;

const trackSchema = v.object({
  uri: v.string(),
  title: v.string(),
  artists: v.array(v.string()),
  album: v.nullable(v.string()),
  lengthMs: v.nullable(v.number()),
  /** Only of an album that has an address. */
  albumUri: v.optional(v.string()),
  /** In the order of `artists`, only if any of them has an address. */
  artistUris: v.optional(v.array(v.nullable(v.string()))),
});

const artistSchema = v.object({
  uri: v.nullable(v.string()),
  name: v.string(),
});

const albumSchema = v.object({
  uri: v.string(),
  name: v.string(),
  artists: v.array(v.string()),
  trackCount: v.nullable(v.number()),
});

const folderSchema = v.object({
  uri: v.string(),
  name: v.string(),
});

const startSchema = v.object({
  type: v.literal("start"),
  link: v.boolean(),
  sources: v.array(
    v.object({
      id: v.string(),
      name: v.string(),
      status: v.picklist(["searching", "not_supported"]),
    }),
  ),
});

const sourceSchema = v.object({
  type: v.literal("source"),
  id: v.string(),
  status: v.picklist(["done", "failed", "timed_out"]),
  tracks: v.array(trackSchema),
  artists: v.array(artistSchema),
  albums: v.array(albumSchema),
  /** Only of a folder, and of the list of sources. */
  folders: v.optional(v.array(folderSchema), []),
  /** There is more than is listed. */
  more: v.optional(v.boolean(), false),
  /** The songs of the folder cannot be added together. */
  tooMany: v.optional(v.boolean(), false),
});

const lineSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.variant("type", [
    startSchema,
    sourceSchema,
    v.object({
      type: v.literal("end"),
      reason: v.picklist(["complete", "replaced"]),
    }),
  ]),
);

export type FolderRow = v.InferOutput<typeof folderSchema>;
export type TrackRow = v.InferOutput<typeof trackSchema>;
export type ArtistRow = v.InferOutput<typeof artistSchema>;
export type AlbumRow = v.InferOutput<typeof albumSchema>;
export type Answer =
  v.InferOutput<typeof startSchema> | v.InferOutput<typeof sourceSchema>;
/** `invalid`: the server rejects the request. `lost`: it did not all arrive. */
export type Ended = "complete" | "replaced" | "invalid" | "lost";

/** Ask the sources, and hand over each line as it arrives. */
export function askSources(
  path: "search" | "open",
  body: Record<string, unknown>,
  onAnswer: (answer: Answer) => void,
): { stop: () => void; ended: Promise<Ended> } {
  const abort = new AbortController();
  return {
    stop: () => {
      abort.abort();
    },
    ended: read(path, body, onAnswer, abort),
  };
}

/** Never rejects. */
async function read(
  path: string,
  body: Record<string, unknown>,
  onAnswer: (answer: Answer) => void,
  abort: AbortController,
): Promise<Ended> {
  let timer: number | undefined;
  const watchSilence = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      abort.abort();
    }, SILENCE);
  };
  try {
    watchSilence();
    const response = await fetch(apiUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: abort.signal,
    });
    if (response.status === 400) return "invalid";
    if (!response.ok || !response.body) return "lost";
    const reader = response.body.getReader();
    // It keeps the first bytes of a letter that the network has cut in two.
    const decoder = new TextDecoder();
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return "lost";
      watchSilence();
      const lines = (rest + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      rest = lines.pop() ?? "";
      for (const line of lines) {
        const message = v.parse(lineSchema, line);
        if (message.type === "end") return message.reason;
        onAnswer(message);
      }
    }
  } catch {
    abort.abort(); // So that the server drops what is still waiting.
    return "lost";
  } finally {
    window.clearTimeout(timer);
  }
}
