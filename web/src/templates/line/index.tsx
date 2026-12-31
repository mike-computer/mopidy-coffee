/** Line: transit signage, and the queue as a route, after `design/concepts/2-line`. */
import { useRef } from "react";

import { openDialog } from "../../core/dialog";
import { useQueueFocus } from "../../core/page";
import { useAppState } from "../../core/store";
import { Messages } from "../../shared/Messages";
import { useRootColours } from "../../shared/use-root-colours";
import { Logo, LookIcon } from "./icons";
import { Progress } from "./Progress";
import { Queue } from "./Queue";
import { INK, lines, noSign, signs } from "./schemes";
import { Search } from "./Search";
import { SearchButton } from "./SearchButton";
import { Song } from "./Song";
import { sourceOf } from "./sources";
import { Transport } from "./Transport";
import { Volume } from "./Volume";
import { Wipe } from "./Wipe";

/** The line of the current track's source; none without a track. */
function useLine(): number | null {
  return useAppState(({ player }) => {
    const current = player?.playback.current;
    return current ? sourceOf(current.uri).line : null;
  });
}

export { Cover } from "./Cover";

export default function Line() {
  const line = useLine();
  const colour = line === null ? INK : lines[line]!.colour;
  useRootColours(line === null ? noSign : signs[line]!, colour);
  const heading = useRef<HTMLHeadingElement>(null);
  // The queue is always shown, so there is no control to give the focus back.
  const opener = useRef<HTMLElement>(null);
  useQueueFocus(heading, opener);

  return (
    <main className="line">
      <header data-player className="line-sign">
        <Wipe colour={colour} />
        <div className="line-bar">
          <div data-slot="name" className="line-name">
            <Logo />
            <h1>Mopidy Coffee</h1>
            <button
              type="button"
              className="line-look"
              aria-label="Change look"
              data-opens="templates"
              onClick={() => {
                openDialog({ kind: "templates" });
              }}
            >
              <LookIcon />
            </button>
          </div>
          <div data-slot="notice" data-player className="line-notice">
            <Messages />
          </div>
          <SearchButton place="bar" />
        </div>
        <Song />
        <div data-player className="line-dock">
          <Progress />
          <Transport />
          <SearchButton place="dock" />
          <Volume />
        </div>
      </header>
      <Queue heading={heading} />
      <Search />
    </main>
  );
}
