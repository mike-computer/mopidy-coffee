/**
 * Music that must not break a layout: "Odd music" in openspec/ROADMAP.md.
 *
 * Add a new way to break a layout here first.
 */
import type { Entry } from "../api/messages";
import { entry } from "./messages";

/** A live stream also says what is on air, which is part of the playback. */
export type OddTrack = Entry & { streamTitle?: string };

const lower =
  "aàảãáạăằẳẵắặâầẩẫấậbcdđeèẻẽéẹêềểễếệghiìỉĩíịklmnoòỏõóọôồổỗốộơờởỡớợpqrstuùủũúụưừửữứựvxyỳỷỹýỵ";

/** The whole alphabet with every tone, small and capital. */
export const vietnameseLetters = lower + lower.toLocaleUpperCase("vi");

/** The same text as title, artist and album, so that every place gets it. */
const everywhere = (title: string, artist = title, album = title) => ({
  title,
  artists: [artist],
  album,
});

const long = "The Long and Winding Road That Never Ends ".repeat(6).trim();
const unbroken = "01-final_master(remastered)[www.example.org]".repeat(5);

const variants: Record<string, Partial<OddTrack>> = {
  "a plain song": {
    title: "Black Coffee",
    artists: ["Peggy Lee"],
    album: "Black Coffee",
  },
  "one character": everywhere("I", "M", "W"),
  "a middle-sized title": everywhere(
    "The Girl from Ipanema Again",
    "Antônio Carlos Jobim",
    "Getz/Gilberto",
  ),
  "very long": everywhere(long),
  "no spaces": everywhere(unbroken),
  "one long word": everywhere("Donaudampfschifffahrtsgesellschaft"),
  capitals: everywhere("WWWWWWWWWW MMMMMMMMMM", "MAXIMUM WIDTH"),
  Vietnamese: everywhere(
    "MƯA RỪNG VÀ NHỮNG ĐÊM THỨC TRẮNG Ở SÀI GÒN ỖẴỂỮ",
    "Trịnh Công Sơn và Khánh Ly ỤỰẠỢ",
    "Tuyển tập những tình khúc bất hủ: Diễm xưa, Ướt mi",
  ),
  "every Vietnamese letter": { title: vietnameseLetters },
  Chinese: everywhere("月亮代表我的心".repeat(4), "鄧麗君", "島國之情歌"),
  Japanese: everywhere(
    "上を向いて歩こう（スキヤキ）".repeat(3),
    "さかもと きゅう",
    "ベスト・アルバム",
  ),
  Korean: everywhere(
    "밤편지 그리고 아주 긴 가을 아침".repeat(3),
    "아이유",
    "팔레트",
  ),
  Arabic: everywhere(
    "أنت عمري وكل ليلة وكل يوم من أيام حياتي الطويلة جدا",
    "أم كلثوم",
    "الأطلال",
  ),
  emoji: everywhere("🎵☕️👨‍👩‍👧‍👦 Party 🎉🔥".repeat(3), "🎤", "💿🌈"),
  "line breaks": everywhere("First line\nSecond line\r\n\nFourth line"),
  "HTML-like text": everywhere(
    "<img src=x onerror=alert(1)>",
    "<b>Bold</b> &amp; Co",
    "</li><script>alert(1)</script>",
  ),
  "only an address": {
    uri: "file:///music/untagged/track_0007_final_v2.mp3",
    title: "track_0007_final_v2.mp3",
    artists: [],
    album: null,
    lengthMs: null,
  },
  "a live stream": {
    uri: "https://radio.example.org/live",
    title: "Radio Coffee 101.5",
    artists: [],
    album: null,
    lengthMs: null,
    streamTitle: "Nina Simone - Sinnerman (live at the Village Gate, 1961)",
  },
  "a live stream with a long stream title": {
    uri: "https://radio.example.org/long",
    title: "Radio",
    artists: [],
    album: null,
    lengthMs: null,
    streamTitle: unbroken,
  },
  "many artists": {
    title: "We Are the World",
    artists: Array.from({ length: 24 }, (_, i) => `Singer Number ${String(i)}`),
    album: "Charity",
  },
  "3 seconds": { title: "Jingle", lengthMs: 3_000 },
  "over one hour": { title: "Live Set", lengthMs: 4_000_000 },
  "over ten hours": { title: "Rain Sounds", lengthMs: 40_000_000 },
};

export const oddTracks: Record<string, OddTrack> = Object.fromEntries(
  Object.entries(variants).map(([name, values], index) => [
    name,
    { ...entry(index + 1), ...values },
  ]),
);

const all = Object.values(oddTracks);

/** Queue ids from 1 on, as after a restart of Mopidy. */
const numbered = (tracks: OddTrack[]) =>
  tracks.map((track, index) => ({ ...track, tlid: index + 1 }));

const repeat = (length: number, track: (index: number) => OddTrack) =>
  numbered(Array.from({ length }, (_, index) => track(index)));

export const oddQueues: Record<string, Entry[]> = {
  empty: [],
  "one track": [entry(1)],
  "the same track three times": repeat(3, () => entry(1)),
  "every odd track": numbered(all),
  // Counts of three digits, and below of four: the longest words about a queue.
  "120 tracks": repeat(120, (index) => all[index % all.length] ?? entry(1)),
  "1000 tracks": repeat(1000, (index) => all[index % all.length] ?? entry(1)),
};
