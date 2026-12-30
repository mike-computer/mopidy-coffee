/** The texts that were searched for, kept on this device. */
const KEY = "mopidy-coffee.searches";

export function readRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    const isTexts =
      Array.isArray(value) && value.every((text) => typeof text === "string");
    return isTexts ? value : [];
  } catch {
    return []; // The browser refuses storage, or something else wrote there.
  }
}

export function writeRecent(texts: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(texts));
  } catch {
    // Then the texts last as long as the page.
  }
}
