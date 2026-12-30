/** A cover's place: the drawing of the look, and above it the cover once loaded. */
import type { CSSProperties, ReactNode } from "react";

import { useCover } from "../core/covers";

export function CoverPicture({
  uri,
  className,
  style,
  children,
}: {
  /** Of the song, album or artist; "" while there is none. */
  uri: string;
  /** The place: its size and shape. */
  className: string;
  style?: CSSProperties;
  /** The drawing. */
  children: ReactNode;
}) {
  const { ref, cover } = useCover(uri);
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={"cover " + className}
      style={style}
    >
      {children}
      {/* By the URL: a new cover is a new element, which fades in. */}
      {cover && (
        <img key={cover.url} src={cover.url} alt="" draggable={false} />
      )}
    </span>
  );
}
