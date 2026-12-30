/** The only content of a template's place `notice`. */
import { useLayoutEffect, useRef } from "react";

import { useCommand } from "../core/commands";
import { dismissNotice, useNotice } from "../core/notice";
import { type AppStatus, useAppStatus } from "../core/store";
import { holdOffer, undo, useOffer } from "../core/undo";

const problems: Record<Exclude<AppStatus, "live">, string> = {
  connecting: "Connecting…",
  waiting: "Waiting for Mopidy…",
  busy: "Mopidy is busy",
  reconnecting: "Reconnecting…",
};

/*
 * In pixels, like the frame: the plate's place does not grow with the root
 * font, so neither may what it holds.
 */
const button =
  "min-h-[44px] min-w-[44px] shrink-0 px-[8px] text-[15px] font-semibold underline focus-visible:outline-3 focus-visible:-outline-offset-3";

function UndoButton() {
  const ref = useRef<HTMLButtonElement>(null);
  const pending = useCommand("undo")?.status === "pending";
  useLayoutEffect(() => {
    const element = ref.current!;
    // However it goes: a removed element gets neither `blur` nor `pointerleave`.
    return () => {
      holdOffer(false);
      if (document.activeElement !== element) return;
      document
        .querySelector<HTMLElement>("[data-queue-heading]")
        ?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      className={button}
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
 * A problem of the connection, else the newest failed command, else the offer to
 * undo: the problem explains the failure. Empty, it draws nothing.
 */
export function Messages() {
  const status = useAppStatus();
  const notice = useNotice();
  const step = useOffer();
  const failure = status === "live" ? notice : null;
  const offer = status === "live" && failure === null ? step : undefined;
  const text =
    status === "live" ? (failure ?? offer?.text ?? null) : problems[status];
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
      {offer && <UndoButton />}
      {failure !== null && (
        <button type="button" className={button} onClick={dismissNotice}>
          Dismiss
        </button>
      )}
    </div>
  );
}
