import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import { devMopidyUrl } from "./dev-mopidy.ts";

export default defineConfig({
  base: "/coffee/",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "../src/mopidy_coffee/static",
    emptyOutDir: true,
  },
  server: {
    proxy: { "/coffee/api": devMopidyUrl },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    coverage: {
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/main.tsx", "src/**/*.test.{ts,tsx}"],
      reporter: ["text"],
      thresholds: { statements: 75, branches: 75, functions: 75, lines: 75 },
    },
  },
});
