/**
 * The dialogs that every look shares. They belong to the app, so that they stay
 * open while the look behind them changes.
 */
import { type ReactNode, useLayoutEffect, useRef } from "react";

import { closeDialog, openDialog, useDialog } from "../core/dialog";
import { formatTime } from "../core/position";
import {
  capsOf,
  type Group,
  isSign,
  setSigns,
  shortcuts,
  shortcutsOf,
  useSigns,
  useTooltip,
} from "../core/shortcuts";
import type { Entry } from "../core/store";
import { chooseTemplate, templates, useTemplates } from "../core/template";
import { addressBehind } from "./music";
import { MusicText } from "./MusicText";
import { AlbumLink, ArtistLinks } from "./SongLinks";

const button =
  "min-h-11 rounded-look bg-wash px-4 font-semibold focus-visible:outline-3 focus-visible:outline-focus";

export function Dialogs() {
  const dialog = useDialog();
  switch (dialog?.kind) {
    case "templates":
      return (
        // Another look has replaced the control that opened the list of looks.
        <Modal key="templates" title="Choose a look" orphaned={focusLooks}>
          <Looks />
        </Modal>
      );
    case "shortcuts":
      return (
        <Modal
          key="shortcuts"
          title="Keyboard shortcuts"
          orphaned={focusLooks}
          wide
        >
          <Shortcuts />
        </Modal>
      );
    case "song":
      return (
        <Modal
          key="song"
          title="Song details"
          untitled
          orphaned={() => {
            focusEntry(dialog.entry.tlid);
          }}
        >
          <SongDetails entry={dialog.entry} streamTitle={dialog.streamTitle} />
        </Modal>
      );
    case undefined:
      return null;
  }
}

function focusLooks(): void {
  document.querySelector<HTMLElement>('[data-opens="templates"]')?.focus();
}

/**
 * The entry's row, else the queue's heading. Without scrolling: the page stays
 * where the user left it.
 */
function focusEntry(tlid: number): void {
  const target =
    document.querySelector<HTMLElement>(
      `[data-tlid="${String(tlid)}"] [data-details]`,
    ) ?? document.querySelector<HTMLElement>("[data-queue-heading]");
  target?.focus({ preventScroll: true });
}

function Modal({
  title,
  orphaned,
  wide = false,
  untitled = false,
  children,
}: {
  title: string;
  /** Where the focus goes when the control that opened the dialog is gone. */
  orphaned: () => void;
  /** Two columns where there is room, and the focus on the title. */
  wide?: boolean;
  /** The content has a heading of its own; the title is only said. */
  untitled?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const tooltip = useTooltip();
  // As when it opened: the dialog keeps its subject.
  const fallback = useRef(orphaned);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const opener = document.activeElement;
    const orphaned = fallback.current;
    element.showModal();
    heading.current?.focus();
    return () => {
      // Closed while still in the page, the browser gives the focus back.
      element.close();
      if (opener && !opener.isConnected) orphaned();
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
      className={`m-auto max-h-[85dvh] ${wide ? "w-[min(52rem,calc(100vw-24px))]" : "w-[min(28rem,calc(100vw-24px))]"} overflow-y-auto rounded-look bg-surface p-4 font-body text-on-surface select-text backdrop:bg-black/60`}
    >
      <h2
        id="dialog-title"
        // Or a long list would open at its end, at its first control.
        ref={wide ? heading : undefined}
        tabIndex={wide ? -1 : undefined}
        className={
          untitled ? "sr-only" : "mb-3 text-xl font-semibold outline-none"
        }
      >
        {title}
      </h2>
      {children}
      <button
        type="button"
        className={`${button} mt-3 w-full`}
        title={tooltip("close", "Close")}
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
      <button
        type="button"
        className={`${button} mt-3 w-full`}
        onClick={() => {
          openDialog({ kind: "shortcuts" });
        }}
      >
        Keyboard shortcuts
      </button>
    </>
  );
}

const groups: [Group, string][] = [
  ["everywhere", "Everywhere"],
  ["search", "In the search"],
  ["queue", "In the queue"],
];

/** Every shortcut and what it does, and the switch for signs and digits. */
function Shortcuts() {
  const signs = useSigns();
  return (
    <>
      <div className="mb-4 gap-x-10 md:columns-2">
        {groups.map(([group, name]) => (
          <section key={group} className="mb-4 break-inside-avoid last:mb-0">
            <h3 className="mb-1 font-semibold">{name}</h3>
            <dl>
              {shortcutsOf(group).map((id) => (
                <div
                  key={id}
                  className="flex min-h-9 items-center justify-between gap-3"
                >
                  <dt>{shortcuts[id].does}</dt>
                  {/* Two pairs of keys wrap, or they stick out of a narrow sheet. */}
                  <dd className="flex max-w-[65%] shrink-0 flex-wrap justify-end gap-2 text-sm">
                    {isSign(id) && !signs
                      ? "Off"
                      : shortcuts[id].keys.map((key) => (
                          <Caps key={key} caps={capsOf(key)} />
                        ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={signs}
        className={`${button} flex w-full items-center justify-between gap-3 text-left`}
        onClick={() => {
          setSigns(!signs);
        }}
      >
        <span>Use - + / ? and 1 to 4</span>
        <span aria-hidden="true">{signs ? "On" : "Off"}</span>
      </button>
      <p className="mt-2 text-sm text-muted">
        Turn them off if speech input or a screen reader presses them by
        mistake. Only this device changes.
      </p>
    </>
  );
}

/** Keys that are pressed together. */
function Caps({ caps }: { caps: string[] }) {
  return (
    <span className="flex gap-1">
      {caps.map((cap) => (
        <kbd
          key={cap}
          className="min-w-7 rounded-md border border-current px-1.5 py-0.5 text-center font-body font-semibold"
        >
          {cap}
        </kbd>
      ))}
    </span>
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
  const { title, artists, album, lengthMs } = entry;
  const address = addressBehind(entry);
  const Cover = useTemplates().current?.Cover;
  return (
    <div className="song-details">
      {Cover && <Cover entry={entry} size="tile" />}
      <Field name="Title" className="song-title">
        <MusicText text={title} />
      </Field>
      {streamTitle && (
        <Field name="On air">
          <MusicText text={streamTitle} />
        </Field>
      )}
      {lengthMs !== null && (
        <Field name="Length" className="text-muted">
          {formatTime(lengthMs)}
        </Field>
      )}
      {address && (
        <Field name="Address" className="text-sm text-muted">
          <MusicText text={address} />
        </Field>
      )}
      {(artists.length > 0 || album) && (
        <div className="search-credits">
          {artists.length > 0 && (
            <Field name="Artists">
              <ArtistLinks song={entry} onLeave={closeDialog} />
            </Field>
          )}
          {album && (
            <Field name="Album">
              <AlbumLink song={entry} onLeave={closeDialog} />
            </Field>
          )}
        </div>
      )}
    </div>
  );
}

/** What it is can be seen, so its name is only said. */
function Field({
  name,
  className,
  children,
}: {
  name: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p className={className} data-field={name}>
      <span className="sr-only">{name}: </span>
      {children}
    </p>
  );
}
