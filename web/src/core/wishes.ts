/**
 * A value that the user sets and the server has not shown yet. Until it does, the
 * page shows the wish, so that no update pulls a slider away.
 */
import { type AppState, store } from "./store";

/** Between the starts of two requests. */
const SPACING = 100;
/** How long a wish stays after the last answer, if the server never shows it. */
const PATIENCE = 1_000;

type Wishes = AppState["wishes"];

type Options<K extends keyof Wishes> = {
  /** Resolves to whether the command succeeded. */
  send: (value: number) => Promise<boolean>;
  /** Whether the server shows the wish; `sentAt` is when it was last sent. */
  isReached: (
    wish: NonNullable<Wishes[K]>,
    app: AppState,
    sentAt: number,
  ) => boolean;
};

export function createWish<K extends keyof Wishes>(
  name: K,
  { send, isReached }: Options<K>,
) {
  /** The newest value that waits to be sent. */
  let queued: number | undefined;
  let sending = false;
  let sentAt = -Infinity;
  let startTimer: number | undefined;
  let patienceTimer: number | undefined;

  const underWay = () => sending || queued !== undefined;

  function write(wish: Wishes[K]) {
    store.setState(({ wishes }) => ({ wishes: { ...wishes, [name]: wish } }));
  }

  function drop() {
    queued = undefined;
    window.clearTimeout(startTimer);
    startTimer = undefined;
    window.clearTimeout(patienceTimer);
    if (store.getState().wishes[name]) write(null);
  }

  /** Drop the wish, unless it is still under the finger or on its way. */
  function end() {
    const wish = store.getState().wishes[name];
    if (wish && !wish.held && !underWay()) drop();
  }

  function check(app: AppState) {
    const wish = app.wishes[name];
    if (wish && !wish.held && !underWay() && isReached(wish, app, sentAt)) {
      drop();
    }
  }

  function start() {
    if (sending || startTimer !== undefined || queued === undefined) return;
    const wait = sentAt + SPACING - performance.now();
    if (wait > 0) {
      startTimer = window.setTimeout(() => {
        startTimer = undefined;
        start();
      }, wait);
      return;
    }
    const value = queued;
    queued = undefined;
    sending = true;
    sentAt = performance.now();
    void send(value).then(answered);
  }

  function answered(done: boolean) {
    sending = false;
    if (queued !== undefined) {
      start();
    } else if (!done) {
      end();
    } else {
      patienceTimer = window.setTimeout(end, PATIENCE);
      check(store.getState());
    }
  }

  store.subscribe(check);

  return {
    set(wish: NonNullable<Wishes[K]>, { send }: { send: boolean }) {
      window.clearTimeout(patienceTimer);
      // Sending first: a wish that is not under way may be dropped by `check`.
      if (send) {
        queued = wish.value;
        start();
      }
      write(wish);
    },
    drop,
  };
}
