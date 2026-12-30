/** Stands in for `api/search`, `api/open` and the commands. */
import { vi } from "vitest";

export type Row = Record<string, unknown>;

type FakeRequest = {
  path: string;
  body: Record<string, unknown>;
  aborted: boolean;
  send: (line: unknown) => void;
  /** Bytes as the network cuts them. */
  sendBytes: (bytes: Uint8Array) => void;
  end: () => void;
  breakOff: () => void;
};

type FakeCommand = {
  path: string;
  body: Record<string, unknown>;
  answer: (status: number) => void;
};

/** Replace `fetch` for the length of a test; `vi.unstubAllGlobals` undoes it. */
export function fakeSources() {
  const requests: FakeRequest[] = [];
  const commands: FakeCommand[] = [];
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    const path = url.pathname.replace(/^.*\/api\//, "");
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    if (path !== "search" && path !== "open") {
      return new Promise<Response>((resolve) => {
        const answer = (status: number) => {
          resolve(new Response(null, { status }));
        };
        commands.push({ path, body, answer });
      });
    }
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const readable = new ReadableStream<Uint8Array>({
      start: (controller) => {
        stream = controller;
      },
    });
    const sendBytes = (bytes: Uint8Array) => {
      stream.enqueue(bytes);
    };
    const request: FakeRequest = {
      path,
      body,
      aborted: false,
      sendBytes,
      send: (line) => {
        sendBytes(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
      },
      end: () => {
        stream.close();
      },
      breakOff: () => {
        stream.error(new TypeError("network error"));
      },
    };
    // As in a browser, aborting makes the stream fail.
    init.signal?.addEventListener("abort", () => {
      request.aborted = true;
      stream.error(new DOMException("aborted", "AbortError"));
    });
    requests.push(request);
    return Promise.resolve(new Response(readable));
  });
  return { requests, commands };
}

export const track = (uri: string, values: Row = {}): Row => ({
  uri,
  title: `Title of ${uri}`,
  artists: ["Someone"],
  album: null,
  lengthMs: 213_000,
  ...values,
});

export const artist = (name: string, values: Row = {}): Row => ({
  uri: `fake:artist:${name}`,
  name,
  ...values,
});

export const album = (name: string, values: Row = {}): Row => ({
  uri: `fake:album:${name}`,
  name,
  artists: ["Someone"],
  trackCount: 10,
  ...values,
});

/** The first line: `["local", "YouTube"]` are IDs that are also their names. */
export const start = (names: string[], link = false) => ({
  type: "start",
  link,
  sources: names.map((name) => ({ id: name, name, status: "searching" })),
});

export const answered = (
  id: string,
  rows: { tracks?: Row[]; artists?: Row[]; albums?: Row[] } = {},
  status = "done",
) => ({
  type: "source",
  id,
  status,
  tracks: [],
  artists: [],
  albums: [],
  ...rows,
});

export const complete = { type: "end", reason: "complete" };
