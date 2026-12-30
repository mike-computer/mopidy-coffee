import { mopidy } from "./mopidy.ts";

/**
 * The tests clear the queue, delete every playlist and restart Mopidy, so they
 * must not run against an instance that somebody uses.
 */
export default async function onlyE2eMopidy(): Promise<void> {
  const schemes = (await mopidy("core.get_uri_schemes")) as string[];
  if (!schemes.includes("slow")) {
    throw new Error("This Mopidy is not the one of the tests: use `make e2e`.");
  }
}
