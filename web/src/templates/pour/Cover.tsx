/** The cover, above the drawing that stands where it belongs: the album's ink. */
import type { Entry } from "../../core/store";
import { CoverPicture } from "../../shared/CoverPicture";
import { drawingIndex } from "../../shared/music";
import { drawing } from "./marbling";
import { recipes } from "./schemes";

const classes = {
  slab: "pour-cover",
  row: "pour-thumb",
  tile: "cover-tile",
};

export function Cover({
  entry,
  size,
}: {
  /** Null while nothing is playing. */
  entry: Pick<Entry, "album" | "uri"> | null;
  size: "slab" | "row" | "tile";
}) {
  const { url, clip } = drawing(
    entry ? drawingIndex(entry, recipes.length) : 0,
  );
  return (
    <CoverPicture
      uri={entry?.uri ?? ""}
      className={classes[size]}
      // The outline of the recipe's drop. A tile shows the whole picture.
      style={size === "tile" ? {} : { clipPath: clip }}
    >
      <img src={url} alt="" />
    </CoverPicture>
  );
}
