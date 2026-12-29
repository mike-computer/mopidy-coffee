import { findVersion, type Message, parseMessage } from "./messages";
import { apiUrl } from "./url";

type Handlers = {
  /** Called before the rest of a snapshot is read. False closes the connection. */
  onVersion: (version: string) => boolean;
  onMessage: (message: Message) => void;
  /** Called at most once, when the connection failed or sent nonsense. */
  onLost: () => void;
};

/** Open one push connection, and return a function that closes it. */
export function openEvents({
  onVersion,
  onMessage,
  onLost,
}: Handlers): () => void {
  const source = new EventSource(apiUrl("events"));
  let closed = false;

  function close() {
    closed = true;
    source.close();
  }

  function lose() {
    if (closed) return;
    // Also stops the browser's own retries, which end after an error response.
    close();
    onLost();
  }

  source.onerror = lose;
  source.onmessage = ({ data }: MessageEvent<string>) => {
    if (closed) return;
    let message: Message;
    try {
      const json: unknown = JSON.parse(data);
      const version = findVersion(json);
      if (version !== null && !onVersion(version)) {
        close();
        return;
      }
      message = parseMessage(json);
    } catch (error) {
      console.error("Mopidy Coffee sent an unreadable message", error);
      lose();
      return;
    }
    onMessage(message);
  };
  return close;
}
