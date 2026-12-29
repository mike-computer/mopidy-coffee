import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import type { Entry } from "./store";

export type Dialog =
  | { kind: "templates" }
  | { kind: "song"; entry: Entry; streamTitle: string | null }
  | { kind: "search" };

const dialogStore = createStore<{ dialog: Dialog | null }>(() => ({
  dialog: null,
}));

export function openDialog(dialog: Dialog): void {
  dialogStore.setState({ dialog });
}

export function closeDialog(): void {
  dialogStore.setState({ dialog: null });
}

export function useDialog(): Dialog | null {
  return useStore(dialogStore, ({ dialog }) => dialog);
}
