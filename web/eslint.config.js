import js from "@eslint/js";
import boundaries from "eslint-plugin-boundaries";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const element = (type, captured) => ({
  element: { type, ...(captured && { captured }) },
});

export default defineConfig(
  globalIgnores(["coverage", "playwright-report", "test-results"]),
  js.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    // Includes no-floating-promises and no-misused-promises.
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
  },
  {
    // The architecture rules from "Templates" in CLAUDE.md.
    files: ["src/**/*.{ts,tsx}"],
    plugins: { boundaries },
    settings: {
      "import/resolver": { typescript: { project: "tsconfig.app.json" } },
      "boundaries/elements": [
        { type: "template", pattern: "src/templates/*", capture: ["name"] },
        { type: "api", pattern: "src/api" },
        { type: "core", pattern: "src/core" },
      ],
    },
    rules: {
      "boundaries/dependencies": [
        "error",
        {
          default: "allow",
          policies: [
            {
              from: element("template"),
              disallow: { to: element("template") },
              message: "A template never imports from another template.",
            },
            {
              from: element("template"),
              disallow: { to: element("api") },
              message: "Templates use the shared core, never the API layer.",
            },
            {
              from: element("core"),
              disallow: { to: element("template") },
              message: "The shared core never imports a template.",
            },
          ],
        },
      ],
    },
  },
);
