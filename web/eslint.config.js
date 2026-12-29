import js from "@eslint/js";
import vitest from "@vitest/eslint-plugin";
import tailwind from "eslint-plugin-better-tailwindcss";
import boundaries from "eslint-plugin-boundaries";
import jsxA11y from "eslint-plugin-jsx-a11y-x";
import reactHooks from "eslint-plugin-react-hooks";
import testingLibrary from "eslint-plugin-testing-library";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const element = (type, captured) => ({
  element: { type, ...(captured && { captured }) },
});

const [, nonInteractiveOptions] =
  jsxA11y.configs.recommended.rules[
    "jsx-a11y-x/no-noninteractive-element-interactions"
  ];

export default defineConfig(
  globalIgnores([
    "coverage",
    "layout-screenshots",
    "playwright-report",
    "test-results",
  ]),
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
    files: ["src/**/*.tsx"],
    plugins: { "jsx-a11y-x": jsxA11y, tailwind },
    settings: {
      "better-tailwindcss": {
        entryPoint: "src/index.css",
        // Accept custom classes from `@layer components` in imported CSS.
        detectComponentClasses: true,
      },
    },
    rules: {
      ...jsxA11y.configs.recommended.rules,
      // Closing a dialog by its backdrop needs onClick on the dialog; Escape
      // already works. The first rule has no option for that, but
      // no-static-element-interactions still catches a clickable div.
      "jsx-a11y-x/click-events-have-key-events": "off",
      "jsx-a11y-x/no-noninteractive-element-interactions": [
        "error",
        {
          ...nonInteractiveOptions,
          dialog: [...nonInteractiveOptions.dialog, "onClick"],
        },
      ],
      // Right when a dialog or the search popup opens.
      "jsx-a11y-x/no-autofocus": "off",
      // Safari drops list semantics without list markers unless role="list" is set.
      "jsx-a11y-x/no-redundant-roles": "off",
      // Only classes that do not work, never how they are written.
      "tailwind/no-unknown-classes": "error",
      "tailwind/no-conflicting-classes": "error",
      "tailwind/no-concatenated-classes": "error",
    },
  },
  {
    files: ["src/**/*.test.{ts,tsx}"],
    extends: [vitest.configs.recommended, testingLibrary.configs["flat/react"]],
    rules: {
      // Style only.
      "vitest/prefer-called-exactly-once-with": "off",
      "testing-library/no-wait-for-multiple-assertions": "off",
      "testing-library/render-result-naming-convention": "off",
      // Would forbid document.activeElement in focus tests.
      "testing-library/no-node-access": "off",
    },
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
