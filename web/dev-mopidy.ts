import { loadEnv } from "vite";

// The same variable, from the shell or dev/mopidy/.env, sets the port Docker Compose publishes.
const directory = new URL("../dev/mopidy", import.meta.url).pathname;
const name = "MOPIDY_COFFEE_PORT";
const port = loadEnv("development", directory, name)[name] ?? "6690";

export const devMopidyUrl = `http://localhost:${port}`;
