/** The only way to show a title, artist, album or playlist name. */

const shortened = {
  1: "block truncate",
  2: "line-clamp-2",
  3: "line-clamp-3",
} as const;

export function MusicText({
  text,
  lines,
  fit = false,
  className = "",
}: {
  text: string;
  /** Without it, nothing is shortened. */
  lines?: 1 | 2 | 3 | undefined;
  /** The size was chosen so that the text fits: more room, tighter lines. */
  fit?: boolean;
  className?: string;
}) {
  const room = fit ? "music-fit" : lines === 1 ? "music-line" : "music-clamp";
  const shortening = lines ? `${shortened[lines]} ${room}` : "block";
  return (
    // The direction of the text puts the ellipsis at its reading end, while
    // the block stays aligned with the layout.
    <span
      dir="auto"
      className={`text-left wrap-anywhere ${shortening} ${className}`}
    >
      {text.replace(/[\r\n\u2028\u2029]+/g, " ")}
    </span>
  );
}
