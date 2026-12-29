/** The colour of the line before, wiped off the sign when the source changes. */
import { useState } from "react";

export function Wipe({ colour }: { colour: string }) {
  const [shown, setShown] = useState({ now: colour, before: colour });
  if (shown.now !== colour) setShown({ now: colour, before: shown.now });
  if (shown.before === colour) return null;
  return (
    <div
      key={colour}
      className="line-wipe"
      aria-hidden="true"
      style={{ background: shown.before }}
      onAnimationEnd={() => {
        setShown({ now: colour, before: colour });
      }}
    />
  );
}
