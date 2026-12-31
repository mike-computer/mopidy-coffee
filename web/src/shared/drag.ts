/**
 * The button by which an entry of the queue is moved: a press opens the move
 * buttons, a drag moves the entry itself.
 *
 * The entry's `li` stays in the list as the free place, and its `data-card`
 * follows the pointer. So nothing is measured in advance, and the order in the
 * page is always the real one. No library: none suits a list and a grid with
 * rows of different heights; design.md of add-queue says more.
 */
import { type MouseEvent, type PointerEvent, useEffect, useRef } from "react";
import { flushSync } from "react-dom";

import { dropHeldMove, moveOnto, setMove } from "../core/queue-actions";
import { store } from "../core/store";

/** So far a pointer goes before a press becomes a drag. */
const SLOP = 6;
/** So near the edge of the list it scrolls, at up to so many pixels a second. */
const EDGE = 56;
const SPEED = 900;

/** One drag at a time. */
let dragging = false;

type Point = { x: number; y: number };

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high);

/** What scrolls the list; null where it is the page. */
function scrollerOf(row: Element): Element | null {
  let node = row.parentElement;
  while (node && node !== document.body) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
    node = node.parentElement;
  }
  return null;
}

/** The part of the list that can be seen. */
function visible(scroller: Element | null): { top: number; bottom: number } {
  if (scroller) return scroller.getBoundingClientRect();
  const root = document.documentElement;
  // What the page keeps free below is covered, as by Line's dock.
  const covered = parseFloat(getComputedStyle(root).scrollPaddingBottom) || 0;
  return { top: 0, bottom: root.clientHeight - covered };
}

/** Whether any of the row can be seen. */
export function inSight(row: Element): boolean {
  const { top, bottom } = visible(scrollerOf(row));
  const box = row.getBoundingClientRect();
  return box.bottom > top && box.top < bottom;
}

/**
 * Where the dragged card can be drawn without any of it being lost: outside the
 * list it is cut off, and what covers the list's end would lie on it.
 */
function cardRoom(scroller: Element | null) {
  const { top, bottom } = visible(scroller);
  if (!scroller) {
    return {
      top,
      bottom,
      left: 0,
      right: document.documentElement.clientWidth,
    };
  }
  const { left, right } = scroller.getBoundingClientRect();
  // The list keeps its padding free for what lies on its end, as Pour's edge.
  const covered = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
  return { top, bottom: bottom - covered, left, right };
}

function scrollNear(scroller: Element | null, y: number, seconds: number) {
  const { top, bottom } = visible(scroller);
  const up = top + EDGE - y;
  const down = y - (bottom - EDGE);
  const depth = up > 0 ? -up : Math.max(down, 0);
  const by = clamp(depth / EDGE, -1, 1) * SPEED * seconds;
  if (by) (scroller ?? window).scrollBy({ top: by, behavior: "instant" });
}

/**
 * Whether the dragged entry would lie under the pointer in the other's place.
 * Otherwise rows of two heights would change places in every frame.
 */
function takesPlace(other: DOMRect, own: DOMRect, y: number): boolean {
  if (other.left !== own.left) return true; // Another column of the grid.
  return other.top > own.top
    ? y > other.bottom - own.height
    : y < other.top + own.height;
}

/**
 * Pick the row up. `pointer` is kept up to date by the caller; what is returned
 * ends the drag, and sends the move if `drop` says so.
 */
function lift(
  tlid: number,
  row: HTMLElement,
  from: Point,
  pointer: Point,
): (drop: boolean) => void {
  const card = row.querySelector<HTMLElement>("[data-card]")!;
  const scroller = scrollerOf(row);
  const list = row.closest("ol")!;
  const origin = row.getBoundingClientRect();
  row.dataset.lifted = "";
  /** By how much the card is off its row. */
  let off = { x: 0, y: 0 };

  const follow = () => {
    const { top, bottom } = visible(scroller);
    const y = clamp(pointer.y, top + 1, bottom - 1);
    // Its own card lies on top, so the first row that is not the dragged one.
    const other = document
      .elementsFromPoint(pointer.x, y)
      .map((element) => element.closest<HTMLElement>("[data-tlid]"))
      .find((found) => found && found !== row);
    if (
      other &&
      takesPlace(other.getBoundingClientRect(), row.getBoundingClientRect(), y)
    ) {
      // At once, or the card is off its place for one frame.
      flushSync(() => {
        moveOnto(tlid, Number(other.dataset.tlid));
      });
    }
    const now = row.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const room = cardRoom(scroller);
    // Over the list, not over what stands above it on the page. Where less of
    // the list shows than the card is high, the screen's edge goes first.
    const above = Math.min(
      Math.max(room.top, list.getBoundingClientRect().top),
      room.bottom - box.height,
    );
    // It goes with the pointer, but not out of sight.
    const within = (by: number, start: number, end: number, size: number) =>
      clamp(by, start, Math.max(start, end - size));
    off = {
      x: within(
        pointer.x - from.x - (now.left - origin.left),
        room.left - (box.left - off.x),
        room.right - (box.left - off.x),
        box.width,
      ),
      y: within(
        pointer.y - from.y - (now.top - origin.top),
        above - (box.top - off.y),
        room.bottom - (box.top - off.y),
        box.height,
      ),
    };
    card.style.translate = `${String(off.x)}px ${String(off.y)}px`;
  };

  let before: number | undefined;
  let ended = false;
  let frame = 0;
  const tick = (time: number) => {
    const seconds = before === undefined ? 0 : (time - before) / 1000;
    before = time;
    scrollNear(scroller, pointer.y, seconds);
    follow();
    // What it moved may have taken the row out, which ends the drag in here.
    if (!ended) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return (drop) => {
    ended = true;
    cancelAnimationFrame(frame);
    // Where it was let go, which no frame may have seen.
    if (drop) follow();
    card.style.translate = "";
    delete row.dataset.lifted;
    const held = store.getState().moves.find(({ state }) => state === "held");
    if (drop && held) setMove(tlid, held.after, false);
    else dropHeldMove();
  };
}

export function useGrip(tlid: number, onPress: () => void) {
  const dragged = useRef(false);
  const cancel = useRef<() => void>(null);
  // Somebody has removed the song.
  useEffect(() => () => cancel.current?.(), []);

  const onPointerDown = (down: PointerEvent) => {
    dragged.current = false;
    if (dragging || !down.isPrimary || down.button !== 0) return;
    dragging = true;
    const { pointerId } = down;
    const row = down.currentTarget.closest("li")!;
    const from = { x: down.clientX, y: down.clientY };
    const pointer = { ...from };
    let end: ((drop: boolean) => void) | undefined;
    const abort = new AbortController();
    const finish = (drop: boolean) => {
      abort.abort();
      dragging = false;
      cancel.current = null;
      end?.(drop);
    };
    cancel.current = () => {
      finish(false);
    };
    const move = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (end || Math.hypot(pointer.x - from.x, pointer.y - from.y) < SLOP) {
        return;
      }
      dragged.current = true;
      end = lift(tlid, row, from, pointer);
    };
    const release = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      move(event);
      finish(true);
    };
    const give = (event: globalThis.PointerEvent) => {
      if (event.pointerId === pointerId) finish(false);
    };
    const options = { signal: abort.signal };
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", give, options);
  };

  const press = (event: MouseEvent) => {
    // A drag with the mouse ends in a click, one with a finger does not. Keys
    // and screen readers click with a `detail` of 0.
    const ending = dragged.current && event.detail !== 0;
    dragged.current = false;
    if (!ending) onPress();
  };

  return { onPointerDown, onPress: press };
}
