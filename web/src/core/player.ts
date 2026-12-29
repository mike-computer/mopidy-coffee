/**
 * What a user can do with the player, and what the controls show. The only place
 * that sends these commands.
 */
import { runCommand, useCommand } from "./commands";
import { positionAt, usePosition } from "./position";
import { type AppState, store, useAppState } from "./store";
import { createWish } from "./wishes";

/** The server's position may differ so much from a wished one that it shows. */
const NEAR = 1_500;

export type ButtonState = {
  label: string;
  pending: boolean;
  disabled: boolean;
  pressed?: boolean;
  onPress: () => void;
};

const volumeWish = createWish("volume", {
  send: (volume) => runCommand("volume", "mixer/volume", { volume }),
  isReached: ({ value }, { player }) =>
    player?.mixer.volume === value && player.mixer.mute !== true,
});

const positionWish = createWish("position", {
  send: (positionMs) => runCommand("seek", "playback/seek", { positionMs }),
  isReached: ({ value, tlid }, { player }, sentAt) => {
    if (player?.playback.current?.tlid !== tlid) return true;
    const { playback, playbackReceivedAt: receivedAt } = player;
    // An update from before the request says nothing about it.
    return (
      receivedAt > sentAt &&
      Math.abs(positionAt(playback, receivedAt, performance.now()) - value) <=
        NEAR
    );
  },
});

const isPending = (name: string) =>
  store.getState().commands[name]?.status === "pending";

const canPlay = ({ player }: AppState) =>
  Boolean(player && (player.playback.current || player.queue.length));

const hasSong = ({ player }: AppState) => Boolean(player?.playback.current);

/** Muted, unless a volume is wished: setting it unmutes. */
const isMuted = ({ player, wishes }: AppState) =>
  !wishes.volume && player?.mixer.mute === true;

export function playOrPause(): void {
  const app = store.getState();
  if (isPending("play") || !canPlay(app)) return;
  const playing = app.player?.playback.state === "playing";
  void runCommand("play", playing ? "playback/pause" : "playback/play");
}

/** Leave the current entry, which the request names. */
function leave(name: "next" | "previous") {
  const tlid = store.getState().player?.playback.current?.tlid;
  if (isPending(name) || tlid === undefined) return;
  void runCommand(name, `playback/${name}`, { tlid });
}

export function next(): void {
  leave("next");
}

export function previous(): void {
  leave("previous");
}

export function toggleMute(): void {
  const app = store.getState();
  const unknown = app.player?.mixer.mute ?? null;
  if (isPending("mute") || unknown === null) return;
  void runCommand("mute", "mixer/mute", { mute: !isMuted(app) });
}

export function setVolume(
  value: number,
  { held, send }: { held: boolean; send: boolean },
): void {
  volumeWish.set({ value, held }, { send });
}

export function dropVolume(): void {
  volumeWish.drop();
}

/** A position belongs to the song that was current when it was first set. */
export function setPosition(
  ms: number,
  { held, send }: { held: boolean; send: boolean },
): void {
  const { player, wishes } = store.getState();
  const current = player?.playback.current?.tlid;
  const tlid = wishes.position?.held ? wishes.position.tlid : current;
  if (tlid === undefined || (!held && tlid !== current)) {
    positionWish.drop();
    return;
  }
  positionWish.set({ value: ms, held, tlid }, { send });
}

export function dropPosition(): void {
  positionWish.drop();
}

export function useTransport() {
  const playing = useAppState(
    ({ player }) => player?.playback.state === "playing",
  );
  const playable = useAppState(canPlay);
  const song = useAppState(hasSong);
  const pending = {
    play: useCommand("play")?.status === "pending",
    next: useCommand("next")?.status === "pending",
    previous: useCommand("previous")?.status === "pending",
  };
  return {
    previous: {
      label: "Previous song",
      pending: pending.previous,
      disabled: !song,
      onPress: previous,
    },
    play: {
      label: playing ? "Pause" : "Play",
      playing,
      pending: pending.play,
      disabled: !playable,
      onPress: playOrPause,
    },
    next: {
      label: "Next song",
      pending: pending.next,
      disabled: !song,
      onPress: next,
    },
  };
}

export function useMute(): ButtonState {
  const muted = useAppState(isMuted);
  const unknown = useAppState(
    ({ player }) => (player?.mixer.mute ?? null) === null,
  );
  const pending = useCommand("mute")?.status === "pending";
  return {
    label: "Mute",
    pressed: muted,
    pending,
    disabled: unknown,
    onPress: toggleMute,
  };
}

export function useVolume(): { volume: number | null; muted: boolean } {
  const volume = useAppState(
    ({ player, wishes }) =>
      wishes.volume?.value ?? player?.mixer.volume ?? null,
  );
  return { volume, muted: useAppState(isMuted) };
}

/** Like `usePosition`, this renders again while the position moves. */
export function useProgress() {
  const position = usePosition();
  const lengthMs = useAppState(
    ({ player }) => player?.playback.current?.lengthMs ?? null,
  );
  const stopped = useAppState(
    ({ player }) => player?.playback.state === "stopped",
  );
  const wished = useAppState(({ player, wishes }) =>
    wishes.position && wishes.position.tlid === player?.playback.current?.tlid
      ? wishes.position.value
      : null,
  );
  return {
    position: wished ?? position,
    lengthMs,
    canSeek: lengthMs !== null && !stopped,
  };
}
