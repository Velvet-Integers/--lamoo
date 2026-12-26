import { useSyncExternalStore } from "react";
import { wrapIndex } from "./gallery";

export type PrintMode = "photo" | "ascii";
type ViewerState = { index: number; open: boolean; mode: PrintMode };

/** One shared gallery position, so the hero stack, the film viewer and the terminal stay in step. */
let state: ViewerState = { index: 0, open: false, mode: "photo" };
const SERVER: ViewerState = state;
const listeners = new Set<() => void>();
const set = (next: Partial<ViewerState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const useViewer = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER,
  );
export const getViewer = () => state;
export const setFrame = (i: number) => set({ index: wrapIndex(i) });
export const stepFrame = (d: number) => set({ index: wrapIndex(state.index + d) });
export const openViewer = (i?: number) =>
  set({ open: true, ...(i != null ? { index: wrapIndex(i) } : {}) });
export const closeViewer = () => set({ open: false });
export const setPrintMode = (mode: PrintMode) => set({ mode });
