import { expect, test } from "vitest";

import { oddQueues, oddTracks, vietnameseLetters } from "./odd-music";

const tracks = Object.values(oddTracks);

const texts = {
  title: tracks.map(({ title }) => title),
  artist: tracks.flatMap(({ artists }) => artists),
  album: tracks.flatMap(({ album }) => album ?? []),
};

const kinds: Record<string, (text: string) => boolean> = {
  "one character": (text) => [...text].length === 1,
  "200 characters and more": (text) => text.length >= 200 && /\s/.test(text),
  "no spaces": (text) => text.length >= 200 && !/\s/.test(text),
  Vietnamese: (text) => /[ẤẦẨẪẬẮẰẲẴẶẾỀỂỄỆỐỒỔỖỘỨỪỬỮỰ]/i.test(text),
  Chinese: (text) =>
    /\p{Script=Han}/u.test(text) &&
    !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text),
  Japanese: (text) => /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text),
  Korean: (text) => /\p{Script=Hangul}/u.test(text),
  Arabic: (text) => /\p{Script=Arabic}/u.test(text),
  emoji: (text) => /\p{Extended_Pictographic}/u.test(text),
  "line breaks": (text) => text.includes("\n"),
  "HTML-like text": (text) => /<\w+[^>]*>/.test(text),
};

test("The fixtures cover every kind of odd music", () => {
  for (const [field, values] of Object.entries(texts)) {
    for (const [kind, matches] of Object.entries(kinds)) {
      expect(values.some(matches), `${field}: ${kind}`).toBe(true);
    }
  }

  expect(
    tracks.some(({ uri, title }) => title !== "" && uri.endsWith(`/${title}`)),
    "no title, only the end of the URI",
  ).toBe(true);
  expect(tracks.some(({ artists }) => artists.length === 0)).toBe(true);
  expect(tracks.some(({ album }) => album === null)).toBe(true);
  expect(tracks.some(({ lengthMs }) => lengthMs === null)).toBe(true);
  expect(
    tracks.some(
      ({ lengthMs, streamTitle }) => lengthMs === null && streamTitle,
    ),
    "a live stream with a stream title",
  ).toBe(true);
  expect(tracks.some(({ artists }) => artists.length >= 10)).toBe(true);
  expect(tracks.some(({ lengthMs }) => lengthMs === 3_000)).toBe(true);
  const hour = 3_600_000;
  expect(
    tracks.some(
      ({ lengthMs }) => lengthMs && lengthMs > hour && lengthMs < 10 * hour,
    ),
    "over one hour",
  ).toBe(true);
  expect(
    tracks.some(({ lengthMs }) => lengthMs && lengthMs > 10 * hour),
    "over ten hours",
  ).toBe(true);

  const queues = Object.values(oddQueues);
  expect(queues.some((queue) => queue.length === 0)).toBe(true);
  expect(queues.some((queue) => queue.length === 1)).toBe(true);
  expect(
    queues.some(
      (queue) =>
        queue.length > 1 && new Set(queue.map(({ uri }) => uri)).size === 1,
    ),
    "the same track several times",
  ).toBe(true);
  expect(queues.some((queue) => queue.length === 1000)).toBe(true);
  for (const queue of queues) {
    expect(new Set(queue.map(({ tlid }) => tlid)).size).toBe(queue.length);
  }
  expect(new Set(tracks.map(({ tlid }) => tlid)).size).toBe(tracks.length);
});

test("The fixtures have every Vietnamese letter", () => {
  // 17 consonants and 12 vowels with 6 tones, in both cases.
  const letters = [...vietnameseLetters];
  expect(new Set(letters).size).toBe(letters.length);
  expect(letters).toHaveLength(2 * (17 + 12 * 6));
});
