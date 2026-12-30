/** The cover, above the drawing that stands where it belongs: a pictogram. */
import type { Entry } from "../../core/store";
import { CoverPicture } from "../../shared/CoverPicture";
import { drawingIndex } from "../../shared/music";
import { pictograms } from "./pictograms";

export function Cover({
  entry,
  size,
}: {
  entry: Pick<Entry, "album" | "uri">;
  size: "sign" | "row";
}) {
  const { ground, art } = pictograms[drawingIndex(entry, pictograms.length)]!;
  return (
    <CoverPicture
      uri={entry.uri}
      className={size === "sign" ? "line-cover" : "line-thumb"}
    >
      <svg viewBox="0 0 96 96">
        <path fill={ground} d="M0 0h96v96H0z" />
        {art}
      </svg>
    </CoverPicture>
  );
}
