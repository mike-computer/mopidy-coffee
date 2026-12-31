/** Which ways past the queue the server offers; see `play_now` in `ext.conf`. */
export type Jump = "next" | "now";

/** From the calmest to the one that stops what everybody hears. */
const all: Jump[] = ["next", "now"];

/** The server writes them into the page, so they are the same until it loads again. */
export function offeredJumps(): Jump[] {
  const offered = (document.documentElement.dataset["jumps"] ?? "").split(" ");
  return all.filter((jump) => offered.includes(jump));
}

/** Whether a played song is added again, or gone back to; see `play_again`. */
export const addsPlayedAgain = () =>
  document.documentElement.dataset["again"] !== "jump";
