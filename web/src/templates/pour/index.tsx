/** Pour: marbled ink that recolours with each album, after `design/concepts/1-pour`. */
import { useRef } from "react";

import { openDialog } from "../../core/dialog";
import { usePage, useQueueFocus } from "../../core/page";
import { useAppState } from "../../core/store";
import { drawingIndex } from "../../shared/music";
import { Messages } from "../../shared/Messages";
import { useRootColours } from "../../shared/use-root-colours";
import { Cover } from "./Cover";
import { LookIcon } from "./icons";
import { drawing } from "./marbling";
import { Progress } from "./Progress";
import { Queue } from "./Queue";
import { QueueLink } from "./QueueLink";
import { recipes } from "./schemes";
import { Search } from "./Search";
import { SearchButton } from "./SearchButton";
import { Song } from "./Song";
import { Transport } from "./Transport";
import { Volume } from "./Volume";

/** The recipe of the current track; the neutral first one without one. */
function useRecipe(): number {
  return useAppState(({ player }) => {
    const current = player?.playback.current;
    return current ? drawingIndex(current, recipes.length) : 0;
  });
}

export default function Pour() {
  const page = usePage();
  const recipe = useRecipe();
  const { variables, ink } = recipes[recipe]!;
  useRootColours(variables, ink);
  const heading = useRef<HTMLHeadingElement>(null);
  const queueLink = useRef<HTMLAnchorElement>(null);
  useQueueFocus(heading, queueLink);

  return (
    <main className="pour" data-page={page}>
      {/* The key lets the new ink fade in. */}
      <div
        key={recipe}
        className="pour-pool"
        aria-hidden="true"
        style={{ backgroundImage: `url("${drawing(recipe).pool}")` }}
      />
      <header data-slot="name" data-player className="pour-name">
        <h1>Mopidy Coffee</h1>
        <button
          type="button"
          className="pour-look"
          aria-label="Change look"
          data-opens="templates"
          onClick={() => {
            openDialog({ kind: "templates" });
          }}
        >
          <LookIcon />
        </button>
      </header>
      <div data-slot="notice" data-player className="pour-notice">
        <Messages />
      </div>
      <section data-player className="pour-slab" aria-label="Now playing">
        {/* A real element: the contrast check cannot judge a pseudo one. */}
        <div className="pour-edge" aria-hidden="true" />
        <SlabCover />
        <Song />
        <Progress />
        <Transport />
        <Volume />
        <QueueLink link={queueLink} />
        <SearchButton />
      </section>
      <Queue heading={heading} />
      <Search />
    </main>
  );
}

function SlabCover() {
  const current = useAppState(({ player }) => player?.playback.current) ?? null;
  return <Cover entry={current} size="slab" />;
}
