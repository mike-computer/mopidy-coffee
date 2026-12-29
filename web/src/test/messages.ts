import type { Entry, Snapshot, State } from "../api/messages";

/** Messages as the server sends them, with only the interesting parts spelled out. */

export function entry(tlid: number, values: Partial<Entry> = {}): Entry {
  return {
    tlid,
    uri: `fake:${String(tlid)}`,
    title: `Song ${String(tlid)}`,
    artists: ["Someone"],
    album: null,
    lengthMs: 213_000,
    ...values,
  };
}

export function state(values: Partial<State> = {}): State {
  return {
    playback: {
      state: "stopped",
      current: null,
      positionMs: 0,
      streamTitle: null,
    },
    mixer: { volume: 50, mute: false },
    options: { repeat: false, random: false, single: false, consume: false },
    queue: [],
    ...values,
  };
}

export function snapshot(values: Partial<Snapshot> = {}): Snapshot {
  return {
    type: "snapshot",
    version: "0.1.0",
    busy: false,
    state: state(),
    ...values,
  };
}
