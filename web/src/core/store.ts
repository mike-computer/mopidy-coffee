import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import type { Message, State } from "../api/messages";

export type { Entry } from "../api/messages";

type Player = State & {
  /** When the playback section arrived, by `performance.now()`. */
  playbackReceivedAt: number;
};

export type CommandState =
  | { status: "pending" }
  | { status: "failed"; reason: "failed" | "not-done" | "uncertain" };

/** What the user has set on a slider and the server does not show yet. */
type Wish = {
  value: number;
  /** Under the finger. */
  held: boolean;
};

export type AppState = {
  /** `open` from the first snapshot on: a frozen server still accepts connections. */
  connection: "connecting" | "open" | "reconnecting";
  busy: boolean;
  /** Null until the server knows the state. */
  player: Player | null;
  commands: Record<string, CommandState>;
  /** The position belongs to one entry of the queue. */
  wishes: { volume: Wish | null; position: (Wish & { tlid: number }) | null };
};

export type AppStatus =
  "connecting" | "waiting" | "live" | "busy" | "reconnecting";

export const store = createStore<AppState>(() => ({
  connection: "connecting",
  busy: false,
  player: null,
  commands: {},
  wishes: { volume: null, position: null },
}));

export function applyMessage(message: Message): void {
  switch (message.type) {
    case "snapshot":
      store.setState({
        connection: "open",
        busy: message.busy,
        player: message.state && {
          ...message.state,
          playbackReceivedAt: performance.now(),
        },
      });
      break;
    case "update":
      store.setState(({ busy, player }) => ({
        busy: message.busy ?? busy,
        player: player && {
          playback: message.playback ?? player.playback,
          playbackReceivedAt: message.playback
            ? performance.now()
            : player.playbackReceivedAt,
          mixer: message.mixer ?? player.mixer,
          options: message.options ?? player.options,
          queue: message.queue ?? player.queue,
        },
      }));
      break;
    case "ping":
      break;
  }
}

/** The selector must return a part of the state, never a new object. */
export function useAppState<T>(selector: (state: AppState) => T): T {
  return useStore(store, selector);
}

export function selectStatus({
  connection,
  busy,
  player,
}: AppState): AppStatus {
  if (connection !== "open") return connection;
  if (!player) return "waiting";
  return busy ? "busy" : "live";
}

export function useAppStatus(): AppStatus {
  return useAppState(selectStatus);
}
