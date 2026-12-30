/** Saving the queue as a playlist. Only this sends the command. */
import { sendCommand } from "./commands";
import { say } from "./notice";

/** The name of the command, for its control. */
export const SAVE = "save-playlist";

export async function saveQueue(name: string) {
  const { result } = await sendCommand(SAVE, "playlists/save", { name });
  if (result === "done") say("Playlist saved");
  return result;
}
