/** The only content of a template's place `notice`. */
import { dismissNotice, useNotice } from "../core/notice";
import { type AppStatus, useAppStatus } from "../core/store";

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

/**
 * A problem of the connection, else the newest failed command: the problem
 * explains the failure. Empty, it draws nothing.
 */
export function Messages({
  action,
}: {
  action?: { label: string; run: () => void };
}) {
  const status = useAppStatus();
  const notice = useNotice();
  const failure = status === "live" ? notice : null;
  const text = status === "live" ? failure : problems[status];
  const shown = Boolean(text ?? action);
  return (
    <div
      className={
        shown
          ? `pointer-events-auto flex min-h-full items-center gap-[4px] rounded-look bg-on-surface px-[12px] font-body text-surface ${status === "connecting" ? "appear-late" : ""}`
          : ""
      }
    >
      <p role="status" className="line-clamp-2 flex-1 text-[14px]/[19px]">
        {text}
      </p>
      {action && (
        <button type="button" className={button} onClick={action.run}>
          {action.label}
        </button>
      )}
      {failure !== null && (
        <button type="button" className={button} onClick={dismissNotice}>
          Dismiss
        </button>
      )}
    </div>
  );
}
