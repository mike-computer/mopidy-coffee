/** The drawing that stands where a cover belongs: the album's pictogram. */
import type { Entry } from "../../core/store";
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
    <svg
      className={size === "sign" ? "line-cover" : "line-thumb"}
      viewBox="0 0 96 96"
      aria-hidden="true"
    >
      <path fill={ground} d="M0 0h96v96H0z" />
      {art}
    </svg>
  );
}
