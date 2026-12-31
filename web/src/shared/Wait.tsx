import { use } from "react";

import { Waits } from "../core/waits";

/** How long an entry still waits, where that is known. */
export function Wait({ tlid, className }: { tlid: number; className: string }) {
  return <span className={className}>{use(Waits).get(tlid)}</span>;
}
