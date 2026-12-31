/**
 * What a user can do with the queue, and what the controls show. The only place
 * that sends these commands.
 */
import { isTwice, noteSuccess } from "./add";
import { runCommand, useCommand } from "./commands";
import type { ButtonState } from "./player";
import { addsPlayedAgain, offeredJumps } from "./jumps";
import { applyMoves, reveal, type RowState, splitQueue } from "./queue";
import { type AppState, type Move, store, useAppState } from "./store";
import { runStep } from "./undo";

export type Mode = "repeat" | "random" | "single" | "consume";

const modeNames: Record<Mode, string> = {
  repeat: "Repeat",
  random: "Random",
  single: "Single",
  consume: "Consume",
};

/** How long a move stays after its answer, until the push shows it. */
const SETTLED = 1_000;

const isPending = (name: string) =>
  store.getState().commands[name]?.status === "pending";

const isQueued = (tlid: number) =>
  Boolean(store.getState().player?.queue.some((entry) => entry.tlid === tlid));

export function playEntry(tlid: number): void {
  const name = `play-${String(tlid)}`;
  const current = store.getState().player?.playback.current?.tlid;
  if (isPending(name) || !isQueued(tlid) || tlid === current) return;
  void runCommand(name, "queue/play", { tlid });
}

/**
 * Whether an entry can be played: not one that is still to come while another
 * song is on and the server does not offer "Play now".
 */
const canPlay = ({ player }: AppState, state: RowState): boolean =>
  state === "played" ||
  offeredJumps().includes("now") ||
  !player?.playback.current ||
  player.playback.state === "stopped";

export const useCanPlay = (state: RowState) =>
  useAppState((app) => canPlay(app, state));

/** Whether the button of an entry adds it once more instead of playing it. */
export const addsAgain = (state: RowState) =>
  state === "played" && addsPlayedAgain();

/** Put a copy of a played song at the end of the queue. */
async function addAgain(tlid: number): Promise<void> {
  const name = `play-${String(tlid)}`;
  if (isPending(name) || isTwice(name) || !isQueued(tlid)) return;
  const { undo } = await runStep(
    name,
    "queue/again",
    { tlid },
    "Song added again",
  );
  if (undo !== null) noteSuccess(name);
}

/** What the button of an entry does, and the key for it. */
export function pressEntry(tlid: number, state: RowState): void {
  if (addsAgain(state)) void addAgain(tlid);
  else if (canPlay(store.getState(), state)) playEntry(tlid);
}

export function removeEntry(tlid: number): void {
  const name = `remove-${String(tlid)}`;
  if (isPending(name) || !isQueued(tlid)) return;
  void runStep(name, "queue/remove", { tlid }, "Song removed");
}

/** Whether there are two songs that a shuffle could swap. */
function canShuffle({ player }: AppState): boolean {
  if (!player || player.options.random) return false;
  const split = splitQueue(player.queue, player.playback, false);
  return (split.ordered ? split.next : split.entries).length >= 2;
}

function canClear({ player }: AppState): boolean {
  const current = player?.playback.current?.tlid;
  return Boolean(player?.queue.some(({ tlid }) => tlid !== current));
}

export function shuffle(): void {
  if (isPending("shuffle") || !canShuffle(store.getState())) return;
  void runStep("shuffle", "queue/shuffle", {}, "Songs shuffled");
}

export function clear(): void {
  if (isPending("clear") || !canClear(store.getState())) return;
  void runStep("clear", "queue/clear", {}, "Queue cleared");
}

const CLEAR_PLAYED = "clear-played";

function clearPlayed(): void {
  if (isPending(CLEAR_PLAYED)) return;
  void runStep(
    CLEAR_PLAYED,
    "queue/clear",
    { only: "played" },
    "Played songs cleared",
  );
}

export function useClearPlayed(): ButtonState {
  return {
    label: "Clear played",
    pending: useCommand(CLEAR_PLAYED)?.status === "pending",
    disabled: false, // It stands only beside played songs.
    onPress: clearPlayed,
  };
}

export function toggleMode(mode: Mode): void {
  const { player } = store.getState();
  if (isPending(mode) || !player) return;
  void runCommand(mode, "options", { [mode]: !player.options[mode] });
}

/** The queue around the current entry, as the page shows it. */
function arranged({ player, moves }: AppState) {
  if (!player) return null;
  const { random } = player.options;
  const queue = applyMoves(player.queue, moves, player.playback, random);
  return splitQueue(queue, player.playback, random);
}

/** The `tlid`s that can be moved, in the order in which the page shows them. */
export function arrangeable(app: AppState): number[] {
  const split = arranged(app);
  if (!split) return [];
  return (split.ordered ? split.next : split.entries).map(({ tlid }) => tlid);
}

/** To the place of this index among those that can be moved. */
function moveTo(tlid: number, target: number, held: boolean): void {
  const app = store.getState();
  const ids = arrangeable(app);
  const at = ids.indexOf(tlid);
  if (at === -1 || target === at || target < 0 || target >= ids.length) return;
  // The first place is behind the current song or what was heard, or at the
  // start without order.
  const split = arranged(app);
  const before = split?.ordered
    ? (split.current ?? split.played.at(-1))
    : undefined;
  const start = before?.tlid ?? null;
  const others = ids.toSpliced(at, 1);
  setMove(tlid, target === 0 ? start : others[target - 1]!, held);
}

/** One place up or down, or to the front. */
export function stepMove(tlid: number, to: "first" | -1 | 1): void {
  const at = arrangeable(store.getState()).indexOf(tlid);
  moveTo(tlid, to === "first" ? 0 : at + to, false);
}

/** Into the place of another entry, while the finger is still on it. */
export function moveOnto(tlid: number, other: number): void {
  moveTo(tlid, arrangeable(store.getState()).indexOf(other), true);
}

/**
 * `held` is under the finger: shown, and sent only when set again without. Then
 * the song stays among those shown.
 */
export function setMove(
  tlid: number,
  after: number | null,
  held: boolean,
): void {
  // It has started, or somebody has removed it, while it was dragged.
  if (!held && !arrangeable(store.getState()).includes(tlid)) {
    dropHeldMove();
    return;
  }
  let moves = store.getState().moves.filter(({ state }) => state !== "held");
  const last = moves.at(-1);
  // Only the last one: an earlier one may be what a later one is put behind.
  // Not for a held one, which may be dropped again.
  if (!held && last?.state === "waiting" && last.tlid === tlid) {
    moves = moves.slice(0, -1);
  }
  moves = [...moves, { tlid, after, state: held ? "held" : "waiting" }];
  store.setState({ moves });
  if (!held) reveal(tlid, store.getState());
  void sendMoves();
}

export function dropHeldMove(): void {
  const { moves } = store.getState();
  if (!moves.some(({ state }) => state === "held")) return;
  store.setState({ moves: moves.filter(({ state }) => state !== "held") });
}

function forget(move: Move): void {
  store.setState(({ moves }) => ({
    moves: moves.filter((other) => other !== move),
  }));
}

let sending = false;

/** One after the other, so that none is lost while Mopidy is busy. */
async function sendMoves(): Promise<void> {
  const next = store.getState().moves.find(({ state }) => state === "waiting");
  if (sending || !next) return;
  sending = true;
  const move: Move = { ...next, state: "sent" };
  store.setState(({ moves }) => ({
    moves: moves.map((other) => (other === next ? move : other)),
  }));
  const { tlid, after } = move;
  // One name per song, so that its failure stays while the next one is sent.
  const { result } = await runStep(
    `move-${String(tlid)}`,
    "queue/move",
    { tlid, after },
    "Song moved",
    tlid,
  );
  sending = false;
  if (result === "done") {
    // The push that shows it comes just before or after the answer.
    window.setTimeout(() => {
      forget(move);
    }, SETTLED);
  } else {
    forget(move);
  }
  void sendMoves();
}

export function useQueueTools(): { shuffle: ButtonState; clear: ButtonState } {
  const shufflable = useAppState(canShuffle);
  const clearable = useAppState(canClear);
  const shuffling = useCommand("shuffle")?.status === "pending";
  const clearing = useCommand("clear")?.status === "pending";
  return {
    shuffle: {
      label: "Shuffle",
      pending: shuffling,
      disabled: !shufflable,
      onPress: shuffle,
    },
    clear: {
      label: "Clear",
      pending: clearing,
      disabled: !clearable,
      onPress: clear,
    },
  };
}

export function useMode(mode: Mode): ButtonState {
  const on = useAppState(({ player }) => player?.options[mode] ?? false);
  const unknown = useAppState(({ player }) => !player);
  const pending = useCommand(mode)?.status === "pending";
  return {
    label: modeNames[mode],
    pressed: on,
    pending,
    disabled: unknown,
    onPress: () => {
      toggleMode(mode);
    },
  };
}
