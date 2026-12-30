/** The lines of `api/search` and `api/open`, with only the interesting parts. */

type Row = Record<string, unknown>;

export const track = (uri: string, values: Row = {}): Row => ({
  uri,
  title: `Title of ${uri}`,
  artists: ["Someone"],
  album: null,
  lengthMs: 213_000,
  ...values,
});

export const artist = (name: string, values: Row = {}): Row => ({
  uri: `fake:artist:${name}`,
  name,
  ...values,
});

export const album = (name: string, values: Row = {}): Row => ({
  uri: `fake:album:${name}`,
  name,
  artists: ["Someone"],
  trackCount: 10,
  ...values,
});

export const folder = (name: string, values: Row = {}): Row => ({
  uri: `fake:folder:${name}`,
  name,
  ...values,
});

/** The first line: `["local", "YouTube"]` are IDs that are also their names. */
export const start = (names: string[], link = false) => ({
  type: "start",
  link,
  sources: names.map((name) => ({ id: name, name, status: "searching" })),
});

export const answered = (
  id: string,
  rows: {
    folders?: Row[];
    tracks?: Row[];
    artists?: Row[];
    albums?: Row[];
    more?: boolean;
  } = {},
  status = "done",
) => ({
  type: "source",
  id,
  status,
  tracks: [],
  artists: [],
  albums: [],
  ...rows,
});

export const complete = { type: "end", reason: "complete" };
