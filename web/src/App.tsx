import { formatTime, usePosition } from "./core/position";
import { type AppStatus, useAppState, useAppStatus } from "./core/store";

const statusTexts: Record<AppStatus, string> = {
  connecting: "Connecting to Mopidy…",
  waiting: "Waiting for Mopidy to answer…",
  live: "Connected",
  busy: "Mopidy is busy. Changes may take a while.",
  reconnecting: "Connection lost. Reconnecting…",
};

/** Shows that the core works, until the templates replace it. */
export function App() {
  const status = useAppStatus();
  const hasState = useAppState(({ player }) => player !== null);
  return (
    <main className="p-4 wrap-anywhere">
      <h1 className="text-xl">Mopidy Coffee</h1>
      <p role="status">{statusTexts[status]}</p>
      {hasState && (
        <>
          <CurrentTrack />
          <QueueLength />
        </>
      )}
    </main>
  );
}

function CurrentTrack() {
  const track = useAppState(({ player }) => player?.playback.current);
  if (!track) return <p>Nothing is playing</p>;
  return (
    <>
      <p>{track.title}</p>
      {track.artists.length > 0 && <p>{track.artists.join(", ")}</p>}
      <Position lengthMs={track.lengthMs} />
    </>
  );
}

function Position({ lengthMs }: { lengthMs: number | null }) {
  const position = usePosition() ?? 0;
  const length = lengthMs === null ? "" : ` / ${formatTime(lengthMs)}`;
  return <p>{formatTime(position) + length}</p>;
}

function QueueLength() {
  const count = useAppState(({ player }) => player?.queue.length ?? 0);
  if (count === 0) return <p>The queue is empty</p>;
  return (
    <p>{count === 1 ? "1 song" : `${String(count)} songs`} in the queue</p>
  );
}
