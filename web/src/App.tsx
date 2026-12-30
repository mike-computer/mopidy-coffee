import { Component, type ReactNode } from "react";

import { openDialog } from "./core/dialog";
import { useTemplates } from "./core/template";
import { useTabTitle } from "./core/title";
import { Dialogs } from "./shared/Dialogs";
import { useShortcuts } from "./shared/use-shortcuts";

export function App() {
  const { current, failed } = useTemplates();
  if (current) {
    return (
      <>
        <TabTitle />
        <Shortcuts />
        {/* The key lets another look start fresh after a crash. */}
        <TemplateBoundary key={current.id}>
          <current.Template />
        </TemplateBoundary>
        <Dialogs />
      </>
    );
  }
  if (failed) {
    return <Problem title="Mopidy Coffee could not load completely." />;
  }
  // Nothing, so that the wrong look never appears first.
  return null;
}

/** A component of its own, so that a new track does not redraw the look. */
function TabTitle() {
  useTabTitle();
  return null;
}

/** Another one, so that it does not listen anew when the look changes. */
function Shortcuts() {
  useShortcuts();
  return null;
}

/** Keeps a look that fails while drawing from leaving a blank page. */
class TemplateBoundary extends Component<
  { children: ReactNode },
  { crashed: boolean }
> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <Problem title="This look stopped working.">
        <button
          type="button"
          data-opens="templates"
          className="min-h-11 rounded border px-4"
          onClick={() => {
            openDialog({ kind: "templates" });
          }}
        >
          Choose another look
        </button>
      </Problem>
    );
  }
}

/** A plain page that needs nothing from a template. */
function Problem({ title, children }: { title: string; children?: ReactNode }) {
  return (
    // Its own colours: the page behind keeps those of the look that failed.
    <main className="flex min-h-dvh flex-col items-start gap-4 bg-white p-4 text-neutral-900">
      <h1 className="text-xl">{title}</h1>
      {children}
      <button
        type="button"
        className="min-h-11 rounded border px-4"
        onClick={() => {
          window.location.reload();
        }}
      >
        Reload the page
      </button>
    </main>
  );
}
