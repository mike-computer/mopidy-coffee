/**
 * The controls of the queue: behaviour and names. All looks are in the
 * templates, which give classes and icons.
 */
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { useCommand } from "../core/commands";
import { type RowState, type ShownGroup, toggleGroup } from "../core/queue";
import {
  addsAgain,
  arrangeable,
  type Mode,
  pressEntry,
  removeEntry,
  stepMove,
  useCanPlay,
  useClearPlayed,
  useMode,
  useQueueTools,
} from "../core/queue-actions";
import { useTooltip } from "../core/shortcuts";
import { type Entry, store, useAppState } from "../core/store";
import { ControlButton } from "./Controls";
import { inSight, useGrip } from "./drag";

export function focusQueueHeading(): void {
  document
    .querySelector<HTMLElement>("[data-queue-heading]")
    ?.focus({ preventScroll: true });
}

/**
 * Around the drawing of an entry that can be played, with a badge that says so.
 * A played song is added again, unless the setting says to go back to it.
 */
export function PlayEntry({
  entry,
  state,
  className,
  badge,
  children,
}: {
  entry: Entry;
  state: RowState;
  className: string;
  badge: ReactNode;
  children: ReactNode;
}) {
  const tooltip = useTooltip();
  const command = useCommand(`play-${String(entry.tlid)}`);
  const again = addsAgain(state);
  const offered = useCanPlay(state) && state !== "current";
  if (!offered) return children;
  return (
    <ControlButton
      label={
        again ? `Add to queue again: ${entry.title}` : `Play ${entry.title}`
      }
      title={tooltip("playSong", again ? "Add to queue again" : "Play")}
      pending={command?.status === "pending"}
      disabled={false}
      onPress={() => {
        pressEntry(entry.tlid, state);
      }}
      className={className}
    >
      {children}
      {badge}
      <FocusToRow />
    </ControlButton>
  );
}

/**
 * In a control that goes when its song starts or the music does: its row takes
 * the focus, or the keys would begin at the top of the page again.
 */
function FocusToRow() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const control = ref.current!.parentElement!;
    const row = control.closest("li");
    // In the cleanup of a layout effect it is still in the document.
    return () => {
      if (control.contains(document.activeElement)) {
        row?.focus({ preventScroll: true });
      }
    };
  }, []);
  return <span ref={ref} hidden />;
}

export type RowIcons = Record<
  "remove" | "move" | "front" | "earlier" | "later" | "done",
  ReactNode
>;

/** Rows that are going. Several may go in one update. */
const gone = new WeakSet<Element>();

/**
 * A row that goes gives the focus to the next one that stays, else the previous
 * one. The row is the closest `li` of the returned element's.
 */
function useFocusHeir() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current!.closest("li")!;
    gone.delete(row);
    // In the cleanup of a layout effect the row is still in the document.
    return () => {
      gone.add(row);
      if (!row.contains(document.activeElement)) return;
      const rows = [...row.parentElement!.children].filter(
        (other) => other === row || other.querySelector("[data-remove]"),
      );
      const at = rows.indexOf(row);
      const stays = (other: Element) => !gone.has(other);
      const later = rows.slice(at + 1).find(stays);
      const heir = later ?? rows.slice(0, at).reverse().find(stays);
      // A row that was reached with the keys hands that on.
      const whole = document.activeElement === row;
      const targetIn = (other: Element | null | undefined) => {
        const remove = other?.querySelector<HTMLElement>("[data-remove]");
        return whole && remove ? (other as HTMLElement) : remove;
      };
      const target = targetIn(heir);
      if (!target) {
        focusQueueHeading();
        return;
      }
      // Not to a place that the user has scrolled away from.
      target.focus({ preventScroll: true });
      const seen = inSight(row);
      // Once the row is gone, and the next one is where it will stay.
      queueMicrotask(() => {
        let last = heir!;
        // After the last row of a shortened queue, one that was hidden follows.
        const follower = last.nextElementSibling;
        const next = targetIn(follower);
        if (!later && next && document.activeElement === target) {
          next.focus({ preventScroll: true });
          last = follower!;
        }
        if (seen) {
          last.scrollIntoView({ block: "nearest", behavior: "instant" });
        }
      });
    };
  }, []);
  return ref;
}

/** "Remove" and "Move" of one entry, or the buttons that move it. */
export function RowActions({
  entry: { tlid, title },
  state,
  className,
  icons,
  moveFirst = false,
}: {
  entry: Entry;
  state: RowState;
  className: string;
  icons: RowIcons;
  /** "Move" stands before "Remove", where a look puts it there. */
  moveFirst?: boolean;
}) {
  const [moving, setMoving] = useState(false);
  const removing = useCommand(`remove-${String(tlid)}`)?.status === "pending";
  const row = useFocusHeir();
  const tooltip = useTooltip();
  const movable = state === "next" || state === "plain";
  // Or the buttons would be there again when the song is.
  if (moving && !movable) setMoving(false);
  const open = moving && movable;

  const turn = (to: boolean, focus: string) => {
    flushSync(() => {
      setMoving(to);
    });
    row.current?.querySelector<HTMLElement>(focus)?.focus();
  };
  const grip = useGrip(tlid, () => {
    turn(true, '[data-step="earlier"]');
  });

  const move = movable && (
    <ControlButton
      label={`Move ${title}`}
      title={tooltip("moveSong", "Move")}
      pending={false}
      disabled={false}
      {...grip}
      className="touch-none"
      data-grip=""
    >
      {icons.move}
    </ControlButton>
  );
  return (
    <div ref={row} className={className} data-moving={open || undefined}>
      {open ? (
        <MoveButtons
          tlid={tlid}
          title={title}
          icons={icons}
          onDone={() => {
            turn(false, "[data-grip]");
          }}
        />
      ) : (
        <>
          {moveFirst && move}
          <ControlButton
            label={`Remove ${title}`}
            title={tooltip("removeSong", "Remove")}
            pending={removing}
            disabled={false}
            onPress={() => {
              removeEntry(tlid);
            }}
            data-remove=""
          >
            {icons.remove}
          </ControlButton>
          {!moveFirst && move}
        </>
      )}
    </div>
  );
}

function MoveButtons({
  tlid,
  title,
  icons,
  onDone,
}: {
  tlid: number;
  title: string;
  icons: RowIcons;
  onDone: () => void;
}) {
  const first = useAppState((app) => arrangeable(app)[0] === tlid);
  const last = useAppState((app) => arrangeable(app).at(-1) === tlid);
  const [said, setSaid] = useState("");
  const here = useRef<HTMLParagraphElement>(null);

  const step = (to: "first" | -1 | 1) => {
    // At once, so that the row can be brought into view where it now is.
    flushSync(() => {
      stepMove(tlid, to);
    });
    const ids = arrangeable(store.getState());
    setSaid(`${String(ids.indexOf(tlid) + 1)} of ${String(ids.length)}`);
    here.current
      ?.closest("li")
      ?.scrollIntoView({ block: "nearest", behavior: "instant" });
  };

  return (
    <>
      {/* First, or the button with the focus would be gone before it. */}
      <FocusToRow />
      <ControlButton
        label={`Move ${title} to the front`}
        pending={false}
        disabled={first}
        onPress={() => {
          step("first");
        }}
        data-step="front"
      >
        {icons.front}
      </ControlButton>
      <ControlButton
        label={`Move ${title} earlier`}
        pending={false}
        disabled={first}
        onPress={() => {
          step(-1);
        }}
        data-step="earlier"
      >
        {icons.earlier}
      </ControlButton>
      <ControlButton
        label={`Move ${title} later`}
        pending={false}
        disabled={last}
        onPress={() => {
          step(1);
        }}
        data-step="later"
      >
        {icons.later}
      </ControlButton>
      <ControlButton
        label={`Done moving ${title}`}
        pending={false}
        disabled={false}
        onPress={onDone}
        data-step="done"
      >
        {icons.done}
      </ControlButton>
      <p ref={here} role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}

/** "Shuffle" and "Clear"; the words stay, whatever the icons are. */
export function QueueToolButtons({
  className,
  icons,
}: {
  className: string;
  icons: Record<"shuffle" | "clear", ReactNode>;
}) {
  const { shuffle, clear } = useQueueTools();
  return (
    <>
      <ControlButton {...shuffle} className={className}>
        {icons.shuffle}
        <span>{shuffle.label}</span>
      </ControlButton>
      <ControlButton {...clear} className={className}>
        {icons.clear}
        <span>{clear.label}</span>
      </ControlButton>
    </>
  );
}

/** Around a button that goes together with the songs it is for. */
function Leaving({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = ref.current!;
    // In the cleanup of a layout effect it is still in the document.
    return () => {
      if (place.contains(document.activeElement)) focusQueueHeading();
    };
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

const what: Record<ShownGroup["id"], string> = {
  played: "played songs",
  now: "songs",
  next: "songs to come",
  all: "songs in the queue",
};

/** Shows all of a long group, and then fewer again. */
export function FoldButton({
  group: { id, total, long, cut },
  className,
}: {
  group: ShownGroup;
  className: string;
}) {
  if (!long) return null;
  const folded = cut.before || cut.after;
  const text = folded ? `Show all ${String(total)}` : "Show fewer";
  return (
    <Leaving>
      <ControlButton
        label={`${text} ${what[id]}`}
        pending={false}
        disabled={false}
        onPress={({ currentTarget, detail }) => {
          const above = currentTarget.closest("li")!.previousElementSibling;
          flushSync(() => {
            toggleGroup(id);
          });
          if (!folded) {
            currentTarget.scrollIntoView({
              block: "nearest",
              behavior: "instant",
            });
          } else if (detail === 0 && cut.after) {
            // With the keys, go on at the first of the songs that came, which
            // now stand between.
            (above?.nextElementSibling as HTMLElement | null)?.focus();
          }
        }}
        className={className}
      >
        <span>{text}</span>
      </ControlButton>
    </Leaving>
  );
}

export function ClearPlayedButton({ className }: { className: string }) {
  const clear = useClearPlayed();
  return (
    <Leaving>
      <ControlButton {...clear} className={className}>
        <span>{clear.label}</span>
      </ControlButton>
    </Leaving>
  );
}

const modes: [Mode, string][] = [
  ["repeat", "Start the queue again after the last song"],
  ["random", "Play the songs in any order"],
  ["single", "Stop after the current song"],
  ["consume", "Remove songs from the queue once they have played"],
];

function ModeButton({
  mode,
  title,
  className,
  icon,
}: {
  mode: Mode;
  title: string;
  className: string;
  icon: ReactNode;
}) {
  const state = useMode(mode);
  return (
    <ControlButton {...state} title={title} className={className}>
      {icon}
      <span>{state.label}</span>
    </ControlButton>
  );
}

export function ModeButtons({
  className,
  icons,
}: {
  className: string;
  icons: Record<Mode, ReactNode>;
}) {
  // "Shuffle" does the same where everybody sees it. In random mode, Mopidy also
  // plays songs again. So it is only there to switch off what others switched on.
  const random = useAppState(({ player }) => player?.options.random);
  return modes.map(([mode, title]) => {
    const button = (
      <ModeButton
        key={mode}
        mode={mode}
        title={title}
        className={className}
        icon={icons[mode]}
      />
    );
    if (mode !== "random") return button;
    return (
      random && (
        <Leaving key={mode} className="contents">
          {button}
        </Leaving>
      )
    );
  });
}
