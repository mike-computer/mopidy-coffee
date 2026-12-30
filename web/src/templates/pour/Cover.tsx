/** The cover, above the drawing that stands where it belongs: the album's ink. */
import type { Entry } from "../../core/store";
import { CoverPicture } from "../../shared/CoverPicture";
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
    <CoverPicture
      uri={entry?.uri ?? ""}
      className={size === "slab" ? "pour-cover" : "pour-thumb"}
      // The outline of the recipe's drop.
      style={{ clipPath: clip }}
    >
      <img src={url} alt="" />
    </CoverPicture>
  );
}
