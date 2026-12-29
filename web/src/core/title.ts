import { useEffect } from "react";

import { useAppState } from "./store";

const NAME = "Mopidy Coffee";

/** Name the current track in the browser's tab. */
export function useTabTitle(): void {
  const title = useAppState(({ player }) => player?.playback.current?.title);
  useEffect(() => {
    document.title = title ? `${title} · ${NAME}` : NAME;
  }, [title]);
}
