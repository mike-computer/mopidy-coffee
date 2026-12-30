/** The drawing that stands where a cover belongs: the ink of the album. */
import type { Entry } from "../../core/store";
import { drawingIndex } from "../../shared/music";
import { drawing } from "./marbling";
import { recipes } from "./schemes";

export function Cover({
  entry,
  size,
}: {
  /** Null while nothing is playing. */
  entry: Pick<Entry, "album" | "uri"> | null;
  size: "slab" | "row";
}) {
  const { url, clip } = drawing(
    entry ? drawingIndex(entry, recipes.length) : 0,
  );
  return (
    <img
      src={url}
      alt=""
      className={size === "slab" ? "pour-cover" : "pour-thumb"}
      // The outline of the recipe's drop.
      style={{ clipPath: clip }}
    />
  );
}
