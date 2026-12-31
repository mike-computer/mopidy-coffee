/** The only content of a template's place `notice`. */
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

import { useCommand } from "../core/commands";
import { dismissNotice, useNotice, useSaid } from "../core/notice";
import { type AppStatus, useAppStatus } from "../core/store";
import { hideOffer, holdOffer, undo, useOffer } from "../core/undo";
import { focusQueueHeading } from "./QueueControls";

const problems: Record<Exclude<AppStatus, "live">, string> = {
  connecting: "Connecting…",
  waiting: "Waiting for Mopidy…",
  busy: "Mopidy is busy",
  reconnecting: "Reconnecting…",
};

/** Gets the focus when a focused "Undo" goes, instead of the queue's heading. */
type Heir = RefObject<HTMLElement | null> | undefined;

/*
 * In pixels, like the frame: the plate's place does not grow with the root
 * font, so neither may what it holds.
 */
const button =
  "min-h-[44px] min-w-[44px] shrink-0 px-[8px] text-[15px] font-semibold underline focus-visible:outline-3 focus-visible:-outline-offset-3";

function UndoButton({ heir, hidden }: { heir: Heir; hidden: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const pending = useCommand("undo")?.status === "pending";
  useLayoutEffect(() => {
    const element = ref.current!;
    // Attached already: it stands before the messages.
    const next = heir?.current;
    // However it goes: a removed element gets neither `blur` nor `pointerleave`.
    return () => {
      holdOffer(false);
      if (document.activeElement !== element) return;
      if (next) next.focus({ preventScroll: true });
      else focusQueueHeading();
    };
  }, [heir]);
  return (
    <button
      ref={ref}
      type="button"
      // Only out of sight: gone, it would lose the focus.
      className={hidden ? "sr-only" : button}
      aria-busy={pending || undefined}
      onClick={() => void undo()}
      onPointerEnter={() => {
        holdOffer(true);
      }}
      onPointerLeave={(event) => {
        if (document.activeElement !== event.currentTarget) holdOffer(false);
      }}
      onFocus={() => {
        holdOffer(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.matches(":hover")) holdOffer(false);
      }}
    >
      Undo
    </button>
  );
}

/**
 * A problem of the connection, else the newest failed command, else what a key
 * did, else the offer to undo: the problem explains the failure. Empty, it
 * draws nothing.
 */
export function Messages({ heir }: { heir?: Heir }) {
  const status = useAppStatus();
  const notice = useNotice();
  const step = useOffer();
  const said = useSaid();
  const failure = status === "live" ? notice : null;
  const hidden = status !== "live" || failure !== null;
  const offer = hidden ? undefined : step;
  useEffect(() => (hidden ? hideOffer() : undefined), [hidden]);
  const text =
    status === "live"
      ? (failure ?? said ?? offer?.text ?? null)
      : problems[status];
  return (
    <div
      className={
        text !== null
          ? `pointer-events-auto flex min-h-full items-center gap-[4px] rounded-look bg-on-surface px-[12px] font-body text-surface ${status === "connecting" ? "appear-late" : ""}`
          : ""
      }
    >
      <p role="status" className="line-clamp-2 flex-1 text-[14px]/[19px]">
        {text}
      </p>
      {offer && <UndoButton heir={heir} hidden={said !== null} />}
      {failure !== null && (
        <button type="button" className={button} onClick={dismissNotice}>
          Dismiss
        </button>
      )}
    </div>
  );
}
