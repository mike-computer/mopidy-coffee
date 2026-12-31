import { type RefObject, useRef, useState } from "react";

import { useCommand } from "../core/commands";
import { SAVE, saveQueue } from "../core/playlists";
import { type Level, outdate } from "../core/search";
import { useAppState } from "../core/store";

/** The form that keeps the queue as a playlist, above the list of them. */
export function SaveQueue({
  level,
  list,
}: {
  level: Level;
  list: RefObject<HTMLDivElement | null>;
}) {
  const [name, setName] = useState("");
  const [taken, setTaken] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const empty = useAppState(({ player }) => !player?.queue.length);
  const pending = useCommand(SAVE)?.status === "pending";
  const save = async () => {
    if (empty || pending) return;
    if (!name.trim()) {
      field.current?.focus();
      return;
    }
    const result = await saveQueue(name);
    // Not if the user has gone on meanwhile.
    const here = form.current?.contains(document.activeElement);
    if (result === "taken") {
      setTaken(true); // Until the next letter.
      if (here) {
        field.current?.focus();
        field.current?.select();
      }
      return;
    }
    if (result === "done") {
      setName("");
      outdate(level.id);
    }
    // A phone's keyboard would cover the message.
    if (here) list.current?.focus({ preventScroll: true });
  };

  // Here, not at the bottom, where a phone's keyboard covers it.
  const line = empty
    ? "The queue is empty: nothing to save."
    : taken
      ? "This name is taken. Choose another."
      : "Save the queue as a playlist";
  return (
    <form
      ref={form}
      className="search-save"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p role="status">{line}</p>
      <div className="search-save-row">
        <div className="search-field">
          <input
            ref={field}
            type="text"
            maxLength={60}
            enterKeyHint="done"
            // Or a browser may offer the user's own name, and take Down and Esc.
            autoComplete="off"
            aria-label="Name of the new playlist"
            placeholder="Name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setTaken(false);
            }}
          />
        </div>
        <button
          type="submit"
          className="search-add search-main"
          aria-busy={pending || undefined}
          aria-disabled={empty || undefined}
        >
          Save
        </button>
      </div>
    </form>
  );
}
