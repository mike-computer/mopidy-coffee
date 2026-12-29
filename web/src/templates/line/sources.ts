/** Which line a music source has: its colour, its lane and its badge. */

/** The eight colours of `schemes.ts`; a few known schemes have the concept's. */
const known = new Map([
  ["local", { line: 0, code: "LO" }],
  ["file", { line: 0, code: "FI" }],
  ["spotify", { line: 1, code: "SP" }],
  ["youtube", { line: 2, code: "YT" }],
  ["yt", { line: 2, code: "YT" }],
  ["soundcloud", { line: 3, code: "SC" }],
]);

export type Source = {
  /** The URI scheme, which names the source to screen readers. */
  name: string;
  code: string;
  /** The number of its colour. The lane of the route is this modulo 4. */
  line: number;
};

/**
 * A colour preference, not a list of supported backends: every other scheme
 * gets one of the remaining four colours, the same one for everybody.
 */
export function sourceOf(uri: string): Source {
  const name = uri.includes(":") ? uri.slice(0, uri.indexOf(":")) : "";
  const found = known.get(name);
  if (found) return { name, ...found };
  let hash = 0;
  for (const letter of name) {
    hash = Math.imul(hash, 31) + letter.codePointAt(0)!;
  }
  const code = name.slice(0, 2).toUpperCase() || "?";
  return {
    name: name || "unknown source",
    code,
    line: 4 + (Math.abs(hash) % 4),
  };
}
