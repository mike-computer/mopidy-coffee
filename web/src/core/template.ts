import type { ComponentType } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import type { Entry } from "./store";

/** Every template. The ids are also in TEMPLATES in `__init__.py`. */
export const templates = [
  {
    id: "pour",
    name: "Pour",
    description: "Marbled ink that recolours with each album.",
  },
  {
    id: "line",
    name: "Line",
    description: "The queue is a metro line, and songs are its stations.",
  },
] as const;

export type TemplateId = (typeof templates)[number]["id"];

export type TemplateModule = {
  default: ComponentType;
  /** A cover, or the look's drawing, for the dialogs that every look shares. */
  Cover: ComponentType<{ entry: Pick<Entry, "album" | "uri">; size: "tile" }>;
};

type Loaders = Record<TemplateId, () => Promise<TemplateModule>>;

type TemplatesState = {
  /** Null until the first look is loaded. */
  current: {
    id: TemplateId;
    Template: ComponentType;
    Cover: TemplateModule["Cover"];
  } | null;
  loading: TemplateId | null;
  failed: TemplateId | null;
};

const STORAGE_KEY = "mopidy-coffee.template";

const initial: TemplatesState = { current: null, loading: null, failed: null };
const templatesStore = createStore<TemplatesState>(() => initial);

let loaders: Loaders;
/** Only the latest choice has an effect, however late others arrive. */
let latest = 0;

/** Load the look of this device, else the one configured in Mopidy. */
export async function startTemplates(given: Loaders): Promise<void> {
  loaders = given;
  templatesStore.setState(initial);
  const configured = document.documentElement.dataset.defaultTemplate;
  await show(
    remembered() ?? (isTemplateId(configured) ? configured : templates[0].id),
  );
}

/** Change the look, and remember it on this device. Never rejects. */
export async function chooseTemplate(id: TemplateId): Promise<void> {
  if (await show(id)) remember(id);
}

export function useTemplates(): TemplatesState {
  return useStore(templatesStore);
}

/** Whether the look is now the one asked for. */
async function show(id: TemplateId): Promise<boolean> {
  const call = ++latest;
  templatesStore.setState({ loading: id, failed: null });
  try {
    const module = await loaders[id]();
    if (call !== latest) return false;
    document.documentElement.dataset.template = id;
    templatesStore.setState({
      current: { id, Template: module.default, Cover: module.Cover },
      loading: null,
    });
    return true;
  } catch (error) {
    if (call === latest) {
      console.error(`Mopidy Coffee could not load the look ${id}`, error);
      templatesStore.setState({ loading: null, failed: id });
    }
    return false;
  }
}

function isTemplateId(value: unknown): value is TemplateId {
  return templates.some(({ id }) => id === value);
}

/** Browsers throw when storage is blocked. */
function remembered(): TemplateId | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isTemplateId(value) ? value : null;
  } catch {
    return null;
  }
}

function remember(id: TemplateId): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // The choice then lasts until the page is closed.
  }
}
