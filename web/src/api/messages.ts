import * as v from "valibot";

/** What the server pushes. `state.py` and `hub.py` are the other half. */

const entrySchema = v.object({
  tlid: v.number(),
  uri: v.string(),
  title: v.string(),
  artists: v.array(v.string()),
  album: v.nullable(v.string()),
  lengthMs: v.nullable(v.number()),
  /** Only of an album that has an address. */
  albumUri: v.optional(v.string()),
  /** In the order of `artists`, only if any of them has an address. */
  artistUris: v.optional(v.array(v.nullable(v.string()))),
});

const sections = {
  playback: v.object({
    state: v.picklist(["playing", "paused", "stopped"]),
    current: v.nullable(entrySchema),
    /** Without a current song in the queue: the `tlid` up to which the queue was heard. */
    heard: v.optional(v.number()),
    /** As of the moment the message was sent. */
    positionMs: v.number(),
    streamTitle: v.nullable(v.string()),
  }),
  mixer: v.object({
    volume: v.nullable(v.number()),
    mute: v.nullable(v.boolean()),
  }),
  options: v.object({
    repeat: v.boolean(),
    random: v.boolean(),
    single: v.boolean(),
    consume: v.boolean(),
  }),
  queue: v.array(entrySchema),
};

const stateSchema = v.object(sections);

const snapshotSchema = v.object({
  type: v.literal("snapshot"),
  version: v.string(),
  busy: v.boolean(),
  /** Null until the server has read everything once. */
  state: v.nullable(stateSchema),
});

const messageSchema = v.variant("type", [
  snapshotSchema,
  v.object({
    type: v.literal("update"),
    busy: v.optional(v.boolean()),
    ...v.partial(stateSchema).entries,
  }),
  v.object({ type: v.literal("ping") }),
]);

/** The part that every version must keep, so that an old page notices a new server. */
const versionSchema = v.object({
  type: v.literal("snapshot"),
  version: v.string(),
});

export type Entry = v.InferOutput<typeof entrySchema>;
export type State = v.InferOutput<typeof stateSchema>;
export type Snapshot = v.InferOutput<typeof snapshotSchema>;
export type Message = v.InferOutput<typeof messageSchema>;

/** The version in a snapshot, or null for any other message. */
export function findVersion(data: unknown): string | null {
  const result = v.safeParse(versionSchema, data);
  return result.success ? result.output.version : null;
}

/** Throws when the message does not have the expected shape. */
export function parseMessage(data: unknown): Message {
  return v.parse(messageSchema, data);
}
