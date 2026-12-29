import { openEvents } from "../api/events";
import { applyMessage, store } from "./store";

const FIRST_PAUSE = 1_000;
const LONGEST_PAUSE = 10_000;
/** Waking a phone or a short interruption does not flash a warning. */
const GRACE = 2_000;
/** Two pings and some slack. */
const LONGEST_SILENCE = 35_000;

/**
 * Keep the store up to date while the page is visible.
 *
 * Hidden pages hold no connection, because browsers allow only six per host.
 */
export function startConnection({
  reload = () => {
    window.location.reload();
  },
} = {}): () => void {
  let close: (() => void) | null = null;
  let failures = 0;
  let version: string | null = null;
  let retryTimer: number | undefined;
  let silenceTimer: number | undefined;
  let graceTimer: number | undefined;

  function disconnect() {
    close?.();
    close = null;
    window.clearTimeout(retryTimer);
    window.clearTimeout(silenceTimer);
  }

  function endGrace() {
    window.clearTimeout(graceTimer);
    graceTimer = undefined;
  }

  function connect() {
    disconnect();
    startGrace();
    close = openEvents({
      onVersion: checkVersion,
      onMessage: (message) => {
        watchSilence();
        applyMessage(message);
        if (message.type === "snapshot") {
          // Not earlier: a frozen server still accepts connections.
          failures = 0;
          endGrace();
        }
      },
      onLost: retryLater,
    });
    watchSilence();
  }

  function startGrace() {
    graceTimer ??= window.setTimeout(() => {
      store.setState({ connection: "reconnecting" });
    }, GRACE);
  }

  function watchSilence() {
    window.clearTimeout(silenceTimer);
    silenceTimer = window.setTimeout(retryLater, LONGEST_SILENCE);
  }

  function retryLater() {
    disconnect();
    startGrace();
    const pause = Math.min(FIRST_PAUSE * 2 ** failures, LONGEST_PAUSE);
    failures += 1;
    // Phones do not all return at once after a restart.
    retryTimer = window.setTimeout(connect, pause * (0.5 + Math.random() / 2));
  }

  function checkVersion(current: string): boolean {
    version ??= current;
    if (version === current) return true;
    stop();
    reload();
    return false;
  }

  const isVisible = () => document.visibilityState === "visible";

  function handleVisibility() {
    if (isVisible()) {
      resume();
    } else {
      disconnect();
      endGrace();
    }
  }

  function resume() {
    if (close) return;
    failures = 0;
    connect();
  }

  function handlePageShow(event: PageTransitionEvent) {
    if (event.persisted && isVisible()) resume();
  }

  function handleOnline() {
    if (!isVisible()) return;
    // After a change of network the old connection is dead without an error.
    failures = 0;
    connect();
  }

  function stop() {
    disconnect();
    endGrace();
    document.removeEventListener("visibilitychange", handleVisibility);
    window.removeEventListener("pageshow", handlePageShow);
    window.removeEventListener("online", handleOnline);
  }

  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("pageshow", handlePageShow);
  window.addEventListener("online", handleOnline);
  if (isVisible()) connect();
  return stop;
}
