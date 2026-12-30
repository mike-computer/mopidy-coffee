import { loadEnv } from "vite";

// The same variables, from the shell or dev/mopidy/.env, set the ports Docker
// Compose publishes.
const directory = new URL("../dev/mopidy", import.meta.url).pathname;

function localUrl(name: string, fallback: string): string {
  const port = loadEnv("development", directory, name)[name] ?? fallback;
  return `http://localhost:${port}`;
}

export const devMopidyUrl = localUrl("MOPIDY_COFFEE_PORT", "6690");

/** The second Mopidy of the end-to-end tests, with `coffee/path = /coffee`. */
export const elsewhereUrl = localUrl("MOPIDY_COFFEE_PATH_PORT", "6796");
