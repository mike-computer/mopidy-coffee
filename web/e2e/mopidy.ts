/** What a test does to Mopidy itself, the way another client would. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { expect } from "@playwright/test";

import { devMopidyUrl } from "../dev-mopidy.ts";

/** The test tones, as the source that knows their albums and artists. */
export const TONES = [
  "local:track:1-440hz.ogg",
  "local:track:2-554hz.ogg",
  "local:track:3-659hz.ogg",
];

export async function mopidy(
  method: string,
  params: Record<string, unknown> = {},
  url = devMopidyUrl,
): Promise<unknown> {
  const response = await fetch(`${url}/mopidy/rpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const answer = (await response.json()) as { result?: unknown };
  if (!("result" in answer)) {
    throw new Error(`${method} failed: ${JSON.stringify(answer)}`);
  }
  return answer.result;
}

/** Every test starts from here, whatever the one before it has left. */
export async function reset(url = devMopidyUrl): Promise<void> {
  const call = (method: string, params?: Record<string, unknown>) =>
    mopidy(method, params, url);
  await call("core.playback.stop");
  await call("core.tracklist.clear");
  await call("core.mixer.set_volume", { volume: 50 });
  await call("core.mixer.set_mute", { mute: false });
  for (const mode of ["repeat", "random", "single", "consume"]) {
    await call(`core.tracklist.set_${mode}`, { value: false });
  }
  const playlists = (await call("core.playlists.as_list")) as { uri: string }[];
  for (const { uri } of playlists) {
    await call("core.playlists.delete", { uri });
  }
}

export async function queue(uris = TONES, url = devMopidyUrl): Promise<void> {
  await mopidy("core.tracklist.add", { uris }, url);
}

/** A current song that stays where it is. */
export async function startPaused(): Promise<void> {
  // Mopidy ignores a pause while the song is still starting.
  const state = () => mopidy("core.playback.get_state");
  await mopidy("core.playback.play");
  await expect.poll(state).toBe("playing");
  await mopidy("core.playback.pause");
  await expect.poll(state).toBe("paused");
}

const files = ["compose.yaml", "compose.e2e.yaml"].flatMap((name) => [
  "-f",
  new URL(`../../dev/mopidy/${name}`, import.meta.url).pathname,
]);

async function compose(...args: string[]): Promise<void> {
  await promisify(execFile)("docker", ["compose", ...files, ...args]);
}

export const stopMopidy = (service = "mopidy") => compose("stop", service);

/** Until it answers again. */
export const startMopidy = (service = "mopidy") =>
  compose("up", "--detach", "--wait", "--no-build", "--no-recreate", service);
