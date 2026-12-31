/** How every look words, sizes and draws a track. */
import type { Entry } from "../core/store";

export function artistsText({ artists }: Pick<Entry, "artists">): string {
  return artists.length > 0 ? artists.join(", ") : "Unknown artist";
}

/** A live stream says what is on air in place of artists and album. */
export function byLine(
  entry: Entry,
  streamTitle: string | null,
): { artists: string; album: string | null } {
  if (streamTitle) return { artists: streamTitle, album: null };
  return { artists: artistsText(entry), album: entry.album };
}

/** Which of `count` drawings stands in for the cover: one per album. */
export function drawingIndex(
  entry: Pick<Entry, "album" | "uri">,
  count: number,
): number {
  const text = (entry.album || entry.uri).normalize("NFC");
  // FNV-1a, so that every device draws the same.
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return (hash >>> 0) % count;
}

export type TitleSize = "xl" | "l" | "m" | "s";

const wide =
  /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF00-\uFF60]/u;
const segmenter = new Intl.Segmenter();

/** In tenths of an ordinary letter, to add without rounding errors. */
function width(text: string): number {
  let sum = 0;
  for (const { segment } of segmenter.segment(text)) {
    if (wide.test(segment)) sum += 20;
    else sum += /\p{Lu}/u.test(segment) ? 13 : 10;
  }
  return sum;
}

/** The largest step at which the title is never shortened, else `s`. */
export function titleSize(title: string): TitleSize {
  const words = title.split(/\s+/);
  const total = width(words.join(" "));
  const longest = Math.max(...words.map(width));
  if (total <= 100) return "xl";
  if (total <= 180 && longest <= 100) return "l";
  if (total <= 340 && longest <= 160) return "m";
  return "s";
}

/** The whole address, if the title is only its last part, for want of one. */
export function addressBehind({
  title,
  uri,
}: Pick<Entry, "title" | "uri">): string | null {
  let name = uri.slice(uri.lastIndexOf("/") + 1);
  try {
    name = decodeURIComponent(name);
  } catch {
    // It has a "%" of its own.
  }
  return name === title && title !== uri ? uri : null;
}
