import { useSyncExternalStore } from "react";
import {
  DEFAULT_CAP,
  DEFAULT_CRITERIA,
  LIMITS,
  uid,
  type Dataset,
  type Evidence,
  type Experiment,
  type LabEvent,
  type Project,
  type Revision,
} from "./types";

const GUEST_KEY = "qqq.lab.v1";
/** Guest work and each signed-in person's cache live under separate keys and never mix. */
const keyFor = (userId: string | null) => (userId ? `${GUEST_KEY}.u.${userId}` : GUEST_KEY);

export type LabState = {
  projects: Record<string, Project>;
  experiments: Record<string, Experiment>;
  /** Deleted ids, kept so a signed-in sync removes the cloud copy too. */
  tombstones: Record<string, string>;
  /** ISO time each item was last pushed to the cloud. */
  synced: Record<string, string>;
  history: string[];
};

const EMPTY: LabState = { projects: {}, experiments: {}, tombstones: {}, synced: {}, history: [] };

let state: LabState = EMPTY;
let scope: string | null = null;
let loaded = false;
let storageError: string | null = null;
const listeners = new Set<() => void>();

function read(key: string): LabState {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) return { ...EMPTY, ...(JSON.parse(raw) as Partial<LabState>) };
  } catch {
    /* unreadable storage starts empty */
  }
  return EMPTY;
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  state = read(keyFor(scope));
  window.addEventListener("storage", (e) => {
    if (e.key !== keyFor(scope)) return;
    state = e.newValue ? read(keyFor(scope)) : EMPTY;
    listeners.forEach((l) => l());
  });
}

/**
 * Switches the visible work to one person's cache, or to guest work when null. With forget, the
 * cache being left is erased from this browser (used on sign out).
 */
export function setScope(userId: string | null, forget = false) {
  if (typeof window === "undefined") return;
  load();
  if (userId === scope) return;
  if (forget && scope) {
    try {
      window.localStorage.removeItem(keyFor(scope));
    } catch {
      /* nothing to erase */
    }
  }
  scope = userId;
  state = read(keyFor(scope));
  storageError = null;
  listeners.forEach((l) => l());
}
export const getScope = () => scope;

/** Guest work left in this browser while someone is signed in. Never uploaded on its own. */
export function guestWork(): { projects: number; experiments: number } {
  if (typeof window === "undefined" || !scope) return { projects: 0, experiments: 0 };
  const g = read(GUEST_KEY);
  return {
    projects: Object.keys(g.projects).length,
    experiments: Object.keys(g.experiments).length,
  };
}

/** Moves guest work into the signed-in person's own work. Only runs when they ask for it. */
export function adoptGuestWork(): number {
  if (!scope) return 0;
  const g = read(GUEST_KEY);
  const s = getLab();
  const projects = { ...g.projects, ...s.projects };
  const experiments = { ...g.experiments, ...s.experiments };
  const moved =
    Object.keys(projects).length -
    Object.keys(s.projects).length +
    Object.keys(experiments).length -
    Object.keys(s.experiments).length;
  commit({ ...s, projects, experiments });
  if (!storageError) {
    try {
      window.localStorage.setItem(GUEST_KEY, JSON.stringify({ ...EMPTY, history: g.history }));
    } catch {
      /* the guest copy stays; nothing is lost */
    }
  }
  return moved;
}

/** Characters this browser is holding for the visible work. Browsers allow about 5 million. */
export function storageUse(): number {
  if (typeof window === "undefined") return 0;
  try {
    return window.localStorage.getItem(keyFor(scope))?.length ?? 0;
  } catch {
    return 0;
  }
}

let changeHook: (() => void) | undefined;
/** Called whenever saved agents or experiments change (not for sync bookkeeping). */
export function onLocalChange(fn: () => void) {
  changeHook = fn;
}

function commit(next: LabState) {
  const dirty =
    next.projects !== state.projects ||
    next.experiments !== state.experiments ||
    next.tombstones !== state.tombstones;
  state = next;
  try {
    window.localStorage.setItem(keyFor(scope), JSON.stringify(next));
    storageError = null;
  } catch {
    storageError = "This browser's storage is full. Export or delete older work to keep saving.";
  }
  listeners.forEach((l) => l());
  if (dirty) changeHook?.();
}

export function getStorageError() {
  return storageError;
}
export function useStorageError(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => storageError,
    () => null,
  );
}

/** Drops the oldest revisions over the limit, but never one that is the winner or in view. */
export function pruneRevisions(
  revisions: Revision[],
  keep: (string | undefined)[],
  max: number = LIMITS.revisions,
): Revision[] {
  let drop = revisions.length - max;
  if (drop <= 0) return revisions;
  const must = new Set(keep);
  return revisions.filter((r) => {
    if (drop > 0 && !must.has(r.id)) {
      drop--;
      return false;
    }
    return true;
  });
}

/** Removes saved edits and measurements that belong to revisions that no longer exist. */
export function dropOrphans<T>(byKey: Record<string, T>, revisions: Revision[]): Record<string, T> {
  const ids = new Set(revisions.map((r) => r.id));
  return Object.fromEntries(
    Object.entries(byKey).filter(([k]) => ids.has(k.slice(0, k.lastIndexOf(":")))),
  );
}

function subscribe(cb: () => void) {
  load();
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getLab(): LabState {
  load();
  return state;
}

export function useLab(): LabState {
  return useSyncExternalStore(subscribe, getLab, () => EMPTY);
}

/** True once the browser's saved work has been read (false during server render). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

const now = () => new Date().toISOString();

export function nameFromTask(task: string, fallback = "Untitled agent"): string {
  const t = task.trim().replace(/\s+/g, " ");
  if (!t) return fallback;
  return t.length > 48 ? `${t.slice(0, 45)}...` : t;
}

export function createProject(input: {
  task: string;
  url?: string;
  source?: Evidence;
  dataset?: Dataset;
  name?: string;
}): Project {
  const t = now();
  const p: Project = {
    budget: { cap: DEFAULT_CAP, used: 0, since: t, log: [] },
    id: uid(),
    name:
      input.name ?? nameFromTask(input.task, input.dataset?.name ?? input.url ?? "Untitled agent"),
    task: input.task.trim(),
    createdAt: t,
    updatedAt: t,
    paused: false,
    memory: [],
    revisions: [],
    events: [{ at: t, label: "Agent created" }],
    measures: {},
    states: {},
    criteria: [...DEFAULT_CRITERIA],
    ...(input.url ? { pendingUrl: input.url } : {}),
    ...(input.source ? { source: input.source } : {}),
    ...(input.dataset ? { dataset: input.dataset } : {}),
  };
  commit({ ...getLab(), projects: { ...getLab().projects, [p.id]: p } });
  return p;
}

export function putProject(p: Project) {
  const s = getLab();
  const { [p.id]: _gone, ...tomb } = s.tombstones;
  commit({ ...s, tombstones: tomb, projects: { ...s.projects, [p.id]: p } });
}

export function updateProject(id: string, fn: (p: Project) => Project, touch = true) {
  const s = getLab();
  const cur = s.projects[id];
  if (!cur) return;
  const next = fn(cur);
  commit({ ...s, projects: { ...s.projects, [id]: touch ? { ...next, updatedAt: now() } : next } });
}

export function logEvent(id: string, e: Omit<LabEvent, "at">) {
  updateProject(id, (p) => ({ ...p, events: [...p.events, { at: now(), ...e }].slice(-200) }));
}

export function deleteProject(id: string) {
  const s = getLab();
  const { [id]: _gone, ...rest } = s.projects;
  commit({ ...s, projects: rest, tombstones: { ...s.tombstones, [id]: "projects" } });
}

export function putExperiment(e: Experiment, touch = true) {
  const s = getLab();
  const { [e.id]: _gone, ...tomb } = s.tombstones;
  commit({
    ...s,
    tombstones: tomb,
    experiments: { ...s.experiments, [e.id]: touch ? { ...e, updatedAt: now() } : e },
  });
}

export function updateExperiment(id: string, fn: (e: Experiment) => Experiment) {
  const cur = getLab().experiments[id];
  if (cur) putExperiment(fn(cur));
}

export function deleteExperiment(id: string) {
  const s = getLab();
  const { [id]: _gone, ...rest } = s.experiments;
  commit({ ...s, experiments: rest, tombstones: { ...s.tombstones, [id]: "experiments" } });
}

export function markSynced(ids: string[], at: Record<string, string>) {
  const s = getLab();
  const synced = { ...s.synced };
  let changed = false;
  for (const id of ids) {
    const t = at[id];
    if (t && synced[id] !== t) {
      synced[id] = t;
      changed = true;
    }
  }
  if (changed) commit({ ...s, synced });
}

export function clearTombstones(ids: string[]) {
  const s = getLab();
  if (!ids.length) return;
  const tomb = { ...s.tombstones };
  for (const id of ids) delete tomb[id];
  commit({ ...s, tombstones: tomb });
}

export function pushHistory(line: string) {
  const s = getLab();
  commit({ ...s, history: [...s.history.filter((h) => h !== line), line].slice(-60) });
}

export function clearHistory() {
  commit({ ...getLab(), history: [] });
}

export function clearLocalData() {
  const s = getLab();
  const tombstones = { ...s.tombstones };
  for (const id of Object.keys(s.projects)) tombstones[id] = "projects";
  for (const id of Object.keys(s.experiments)) tombstones[id] = "experiments";
  commit({ ...EMPTY, tombstones });
}

export function sortedProjects(s: LabState): Project[] {
  return Object.values(s.projects).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function sortedExperiments(s: LabState): Experiment[] {
  return Object.values(s.experiments).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Copies an agent. With onlyVariant, the copy starts from that one revision with the chosen
 * interface (A, B or C) in focus, keeps the edits made inside it and records where it came from.
 */
export function forkProject(
  p: Project,
  onlyVariant?: { revisionId: string; variant: number },
): Project {
  const t = now();
  const id = uid();
  let revisions = structuredClone(p.revisions);
  let currentRevision = p.currentRevision;
  let states = structuredClone(p.states);
  let winner = p.winner ? { ...p.winner } : undefined;
  let focus: number | undefined;
  let label = `Forked from "${p.name}"`;
  if (onlyVariant) {
    const at = p.revisions.findIndex((r) => r.id === onlyVariant.revisionId);
    const rev = revisions[at];
    if (rev && rev.specs[onlyVariant.variant]) {
      const letter = ["A", "B", "C"][onlyVariant.variant] ?? "A";
      label = `Forked from interface ${letter} of v${at + 1} of "${p.name}"`;
      const next: Revision = {
        ...rev,
        id: uid(),
        at: t,
        notes: [...rev.notes, label],
        lineage: { project: p.id, revision: rev.id, variant: onlyVariant.variant, version: at + 1 },
      };
      revisions = [next];
      currentRevision = next.id;
      focus = onlyVariant.variant;
      states = {};
      rev.specs.forEach((_, i) => {
        const old = p.states[`${rev.id}:${i}`];
        if (old !== undefined) states[`${next.id}:${i}`] = structuredClone(old);
      });
      winner =
        p.winner && p.winner.revisionId === rev.id
          ? { revisionId: next.id, variant: p.winner.variant, at: p.winner.at }
          : undefined;
    }
  }
  const copy: Project = {
    ...structuredClone(p),
    id,
    name: `${p.name} (fork)`.slice(0, 80),
    createdAt: t,
    updatedAt: t,
    paused: false,
    revisions,
    measures: {},
    states,
    events: [{ at: t, label }],
    forkOf: p.id,
    budget: { cap: DEFAULT_CAP, used: 0, since: t, log: [] },
  };
  delete copy.releases;
  delete copy.release;
  if (currentRevision) copy.currentRevision = currentRevision;
  if (winner) copy.winner = winner;
  else delete copy.winner;
  if (focus != null) copy.focus = focus;
  else delete copy.focus;
  delete copy.shareToken;
  delete copy.pendingUrl;
  putProject(copy);
  return copy;
}

/** Used by sync when an item was deleted on another device. No tombstone is left. */
export function replaceProjects(projects: Record<string, Project>) {
  commit({ ...getLab(), projects });
}

export function dropExperimentLocal(id: string) {
  const s = getLab();
  const { [id]: _gone, ...rest } = s.experiments;
  commit({ ...s, experiments: rest });
}
