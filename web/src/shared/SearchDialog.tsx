/**
 * The dialog of the search popup: opening, focus, scroll position and every way
 * of leaving it. The order of these steps matters; see design.md, section 6.
 */
import {
  type ReactNode,
  type RefObject,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from "react";

import { backInSearch, closeSearch, searchDepth } from "../core/search-page";

/** Where each level was scrolled to; level IDs are never used again. */
const positions = new Map<number, number>();
/** Which row of each level had the focus last, by its place in the list. */
const picks = new Map<number, number>();

export function SearchDialog({
  levelId,
  depth,
  hasResults,
  opened,
  field,
  list,
  className,
  children,
}: {
  /** 0 for the start page. */
  levelId: number;
  depth: number;
  /** Or some are still coming. */
  hasResults: boolean;
  /** Something was opened: an artist, an album or a folder. */
  opened: boolean;
  field: RefObject<HTMLInputElement | null>;
  list: RefObject<HTMLDivElement | null>;
  className: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  /** The level that was shown last while the popup has been open. */
  const shown = useRef(levelId);
  /** Whether the last press began on the dialog itself, beside its content. */
  const pressedBeside = useRef(false);

  const openWithFocus = useEffectEvent((dialog: HTMLDialogElement) => {
    dialog.showModal();
    // What was opened is to be read. On a touch screen the keyboard would cover
    // results, too.
    if (
      opened ||
      (hasResults && window.matchMedia("(pointer: coarse)").matches)
    ) {
      list.current?.focus({ preventScroll: true });
    } else {
      field.current?.focus();
      field.current?.select();
    }
  });

  useLayoutEffect(() => {
    const dialog = ref.current!;
    openWithFocus(dialog);
    return () => {
      // The browser gives the focus back to the control that opened it.
      dialog.close();
    };
  }, []);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    // Closed by the browser while there is a level left to show.
    if (!dialog.open) {
      dialog.showModal();
      list.current?.focus({ preventScroll: true });
    }
    list.current?.scrollTo({
      top: positions.get(levelId) ?? 0,
      behavior: "instant",
    });
  }, [levelId, depth, list]);

  useLayoutEffect(() => {
    // Opening is not coming back to a level: a row focused then, as after a
    // tap on its button, would be ringed in WebKit.
    if (shown.current === levelId) return;
    shown.current = levelId;
    // The control that was pressed may be gone with its level. The list stays
    // for every level, and may still have the focus from the one before.
    const active = document.activeElement;
    if (active === document.body || active === list.current) {
      const rows = list.current?.querySelectorAll<HTMLElement>("[data-pick]");
      const row = rows?.[picks.get(levelId) ?? -1];
      (row ?? list.current)?.focus({ preventScroll: true });
    }
  }, [levelId, list]);

  return (
    <dialog
      ref={ref}
      aria-label="Search"
      className={className}
      // Not `cancel`, which a browser may refuse to let a page prevent.
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        backInSearch();
      }}
      // What is not a key, such as Android's back gesture.
      onCancel={(event) => {
        event.preventDefault();
        if (event.cancelable) backInSearch();
      }}
      // Closed without asking; announced late, so it may be open again.
      onClose={() => {
        if (!ref.current?.open && searchDepth() !== 0) backInSearch();
      }}
      // A press that began in the field and is released elsewhere, as when
      // selecting its text, also clicks the dialog.
      onPointerDown={(event) => {
        pressedBeside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pressedBeside.current) {
          closeSearch();
        }
      }}
      // A row, or a button inside one that was clicked.
      onFocus={({ target }) => {
        const row = target.closest("[data-pick]");
        if (!row) return;
        const rows = list.current!.querySelectorAll("[data-pick]");
        picks.set(levelId, [...rows].indexOf(row));
      }}
      onScrollCapture={(event) => {
        if (event.target === list.current) {
          positions.set(levelId, list.current.scrollTop);
        }
      }}
    >
      {children}
    </dialog>
  );
}
