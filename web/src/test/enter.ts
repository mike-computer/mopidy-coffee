import { applyMessage, type AppStatus, store } from "../core/store";
import { entry, snapshot, state } from "./messages";

const song = entry(1, {
  title: "Black Coffee",
  artists: ["Ella", "Peggy"],
  lengthMs: 213_000,
});

const paused = state({
  playback: {
    state: "paused",
    current: song,
    positionMs: 61_000,
    streamTitle: null,
  },
  queue: [song, entry(2), entry(3)],
});

/** Bring the page into a status, as the server and the connection would. */
export const enter: Record<AppStatus, () => void> = {
  connecting: () => {},
  waiting: () => {
    applyMessage(snapshot({ state: null }));
  },
  live: () => {
    applyMessage(snapshot({ state: paused }));
  },
  busy: () => {
    applyMessage(snapshot({ state: paused, busy: true }));
  },
  reconnecting: () => {
    applyMessage(snapshot({ state: paused }));
    store.setState({ connection: "reconnecting" });
  },
};
