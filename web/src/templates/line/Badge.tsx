/** The source of a track: a code in its colour, and its name for readers. */
import type { CSSProperties } from "react";

import { lines } from "./schemes";
import { sourceOf } from "./sources";

export function Badge({ uri }: { uri: string }) {
  const { name, code, line } = sourceOf(uri);
  const { colour, on } = lines[line]!;
  return (
    <span
      data-badge
      className="line-badge"
      style={{ "--c": colour, "--on": on } as CSSProperties}
    >
      <span aria-hidden="true">{code}</span>
      <span className="sr-only">{name}</span>
    </span>
  );
}
