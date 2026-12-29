/**
 * The dialogs that every look shares. They belong to the app, so that they stay
 * open while the look behind them changes.
 */
import { type ReactNode, useLayoutEffect, useRef } from "react";

import { closeDialog, useDialog } from "../core/dialog";
import { formatTime } from "../core/position";
import type { Entry } from "../core/store";
import { chooseTemplate, templates, useTemplates } from "../core/template";
import { MusicText } from "./MusicText";

const button =
  "min-h-11 rounded-look bg-wash px-4 font-semibold focus-visible:outline-3 focus-visible:outline-focus";

export function Dialogs() {
  const dialog = useDialog();
  switch (dialog?.kind) {
    case "templates":
      return (
        <Modal key="templates" title="Choose a look">
          <Looks />
        </Modal>
      );
    case "song":
      return (
        <Modal key="song" title="Song details">
          <SongDetails entry={dialog.entry} streamTitle={dialog.streamTitle} />
        </Modal>
      );
    // The search popup is each template's own.
    case "search":
    case undefined:
      return null;
  }
}

function Modal({ title, children }: { title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const opener = document.activeElement;
    element.showModal();
    return () => {
      // Closed while still in the page, the browser gives the focus back.
      element.close();
      // Another look has replaced the control that opened the list of looks.
      if (opener && !opener.isConnected) {
        document
          .querySelector<HTMLElement>('[data-opens="templates"]')
          ?.focus();
      }
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      // Announced late: a dialog that React has opened again stays.
      onClose={() => {
        if (!ref.current?.open) closeDialog();
      }}
      className="m-auto max-h-[85dvh] w-[min(28rem,calc(100vw-24px))] overflow-y-auto rounded-look bg-surface p-4 font-body text-on-surface select-text backdrop:bg-black/60"
    >
      <h2 id="dialog-title" className="mb-3 text-xl font-semibold">
        {title}
      </h2>
      {children}
      <button
        type="button"
        className={`${button} mt-3 w-full`}
        onClick={closeDialog}
      >
        Close
      </button>
    </dialog>
  );
}

function Looks() {
  const { current, loading, failed } = useTemplates();
  return (
    <>
      <ul role="list" className="flex flex-col gap-2">
        {templates.map(({ id, name, description }) => (
          <li key={id}>
            <button
              type="button"
              aria-current={current?.id === id ? "true" : undefined}
              className={`${button} flex min-h-14 w-full flex-col items-start justify-center py-2 text-left aria-[current=true]:bg-accent aria-[current=true]:text-on-accent`}
              onClick={() => void chooseTemplate(id)}
            >
              <span>{name}</span>
              <span className="text-sm font-normal">{description}</span>
              {current?.id === id && <span className="text-sm">In use</span>}
              {loading === id && <span className="text-sm">Loading…</span>}
            </button>
            {failed === id && (
              <div className="mt-1 flex flex-col items-start gap-1">
                <p role="alert" className="text-danger">
                  {name} could not be loaded. Check your connection and choose
                  it again.
                </p>
                <button
                  type="button"
                  className={button}
                  onClick={() => {
                    window.location.reload();
                  }}
                >
                  Reload the page
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">
        Only this device changes. Everyone shares the same queue.
      </p>
    </>
  );
}

/** Everything that a look may have had to shorten. */
function SongDetails({
  entry,
  streamTitle,
}: {
  entry: Entry;
  streamTitle: string | null;
}) {
  const fields = [
    ["Title", entry.title],
    ["On air", streamTitle],
    ["Artists", entry.artists.join(", ")],
    ["Album", entry.album],
    ["Length", entry.lengthMs === null ? null : formatTime(entry.lengthMs)],
    ["Address", entry.uri],
  ] as const;
  return (
    <dl>
      {fields.map(
        ([name, value]) =>
          value && (
            <div key={name} className="mb-2">
              <dt className="text-sm text-muted">{name}</dt>
              <dd>
                <MusicText text={value} />
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}
