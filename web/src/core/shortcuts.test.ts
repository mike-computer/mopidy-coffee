import { afterEach, expect, test, vi } from "vitest";

import {
  capsOf,
  findShortcut,
  isSign,
  readKey,
  setSigns,
  type ShortcutId,
} from "./shortcuts";

const press = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
const find = (key: string) =>
  findShortcut(key, ["everywhere", "search", "queue"]);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setSigns(true);
  localStorage.clear();
});

test.each<[string, KeyboardEventInit, string]>([
  ["the sign itself", { key: "+", code: "BracketRight" }, "+"],
  ["a sign with Shift", { key: "?", code: "Minus", shiftKey: true }, "?"],
  ["the key of + without Shift", { key: "=", code: "Equal" }, "+"],
  ["the number pad's +", { key: "+", code: "NumpadAdd" }, "+"],
  ["the number pad's -", { key: "-", code: "NumpadSubtract" }, "-"],
  ["the number pad's /", { key: "/", code: "NumpadDivide" }, "/"],
  ["the number pad's digit", { key: "3", code: "Numpad3" }, "3"],
  ["a hidden /", { key: "Process", code: "Slash" }, "/"],
  ["a hidden ?", { key: "Process", code: "Slash", shiftKey: true }, "?"],
  ["a hidden +", { key: "Process", code: "Equal", shiftKey: true }, "+"],
  ["a hidden -", { key: "Process", code: "Minus" }, "-"],
  ["a hidden Space", { key: "Process", code: "Space" }, "Space"],
  ["a hidden digit", { key: "Process", code: "Digit2" }, "2"],
  ["a dead key", { key: "Dead", code: "Equal" }, "+"],
  ["an unnamed key", { key: "Unidentified", code: "Digit4" }, "4"],
  ["a letter instead of a digit", { key: "ă", code: "Digit1" }, "1"],
  ["Backspace", { key: "Backspace", code: "Backspace" }, "Delete"],
])("Signs work with input methods and other keyboards: %s", (_, init, name) => {
  expect(readKey(press(init))).toBe(name);
});

test.each<[string, KeyboardEventInit]>([
  ["German ß on the key of -", { key: "ß", code: "Minus" }],
  ["Hungarian ü on the key of -", { key: "ü", code: "Minus" }],
  ["Hungarian ó on the key of +", { key: "ó", code: "Equal" }],
])("a letter is never a sign: %s", (_, init) => {
  const key = readKey(press(init));

  expect(key).toBe(init.key);
  expect(find(key)).toBeUndefined();
});

test.each<[string, KeyboardEventInit, string]>([
  ["Cmd +", { key: "+", metaKey: true }, "Mod++"],
  ["Ctrl +", { key: "=", ctrlKey: true }, "Mod++"],
  ["Cmd -", { key: "-", metaKey: true }, "Mod+-"],
  ["Cmd Left", { key: "ArrowLeft", metaKey: true }, "Mod+ArrowLeft"],
  ["Ctrl Right", { key: "ArrowRight", ctrlKey: true }, "Mod+ArrowRight"],
  ["Ctrl Down", { key: "ArrowDown", ctrlKey: true }, "Mod+ArrowDown"],
  ["Alt Left", { key: "ArrowLeft", altKey: true }, "Alt+ArrowLeft"],
  ["Shift Space", { key: " ", shiftKey: true }, "Shift+Space"],
  [
    "Ctrl+Alt Right",
    { key: "ArrowRight", ctrlKey: true, altKey: true },
    "Mod+Alt+ArrowRight",
  ],
])("Browser and screen reader keys stay theirs: %s", (_, init, name) => {
  const key = readKey(press(init));

  expect(key).toBe(name);
  expect(find(key)).toBeUndefined();
});

test.each<[string, ShortcutId, boolean]>([
  ["Space", "play", false],
  ["ArrowRight", "seek", false],
  ["-", "volume", true],
  ["+", "volume", true],
  ["/", "find", true],
  ["Escape", "close", false],
])("%s is the key of %s", (key, id, sign) => {
  expect(find(key)).toBe(id);
  expect(isSign(id)).toBe(sign);
});

test("Blocked storage does not break the keys", async () => {
  vi.resetModules();
  const blocked = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
  const page = await import("./shortcuts");

  expect(page.findShortcut("+", ["everywhere"])).toBe("volume");
  page.setSigns(false);
  expect(page.findShortcut("+", ["everywhere"])).toBeUndefined();
  expect(page.findShortcut("Space", ["everywhere"])).toBe("play");
});

test("the signs that were turned off stay off", async () => {
  setSigns(false);
  vi.resetModules();

  const page = await import("./shortcuts");

  expect(page.findShortcut("/", ["everywhere"])).toBeUndefined();
});

test("the key + is not split at its sign", () => {
  expect(capsOf("+")).toEqual(["+"]);
  expect(capsOf("ArrowLeft")).toEqual(["Left"]);
});

test.each([
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "Cmd", "Option"],
  ["Mozilla/5.0 (X11; Linux x86_64)", "Ctrl", "Alt"],
])("keys are named as on the system: %s", async (agent, mod, alt) => {
  vi.stubGlobal("navigator", { userAgent: agent });
  vi.resetModules();

  const page = await import("./shortcuts");

  expect(page.capsOf("Mod+Enter")).toEqual([mod, "Enter"]);
  expect(page.capsOf("Alt+ArrowUp")).toEqual([alt, "Up"]);
});
