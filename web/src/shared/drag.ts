/**
 * The button by which an entry of the queue is moved: a press opens the move
 * buttons, a drag moves the entry itself.
 */
import { type MouseEvent, type PointerEvent, useEffect, useRef } from "react";

/** So far a pointer goes before a press becomes a drag. */
const SLOP = 6;

/** One drag at a time. */
let dragging = false;

export function useGrip(onPress: () => void) {
  const dragged = useRef(false);
  const listeners = useRef<AbortController>(null);
  useEffect(() => () => listeners.current?.abort(), []);

  const onPointerDown = (down: PointerEvent) => {
    dragged.current = false;
    if (dragging || !down.isPrimary || down.button !== 0) return;
    dragging = true;
    const { pointerId, clientX, clientY } = down;
    const abort = new AbortController();
    listeners.current = abort;
    abort.signal.addEventListener("abort", () => {
      dragging = false;
    });
    const move = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      const far = Math.hypot(event.clientX - clientX, event.clientY - clientY);
      if (far >= SLOP) dragged.current = true;
    };
    const end = (event: globalThis.PointerEvent) => {
      if (event.pointerId === pointerId) abort.abort();
    };
    const options = { signal: abort.signal };
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", end, options);
    window.addEventListener("pointercancel", end, options);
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
