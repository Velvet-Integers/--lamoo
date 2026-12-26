import { useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  clearTombstones,
  dropExperimentLocal,
  getLab,
  getScope,
  markSynced,
  putExperiment,
  putProject,
  replaceProjects,
  setScope,
  updateExperiment,
  updateProject,
} from "./store";
import {
  ProjectSchema,
  token,
  type Experiment,
  type Project,
  type Review,
  type Trial,
} from "./types";

let user: User | null = null;
let ready = false;
let syncState: { busy: boolean; at?: string; error?: string } = { busy: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/**
 * Records who is signed in. When the person changes, the visible work switches to their own
 * cache; on sign out the account's cache is erased from this browser and guest work returns.
 * Returns true when the person changed, so the caller can clear private screens.
 */
export function setUser(u: User | null): boolean {
  ready = true;
  if ((u?.id ?? null) === (user?.id ?? null) && getScope() === (u?.id ?? null)) {
    emit();
    return false;
  }
  clearTimeout(timer);
  queued = false;
  user = u;
  syncState = { busy: false };
  setScope(u?.id ?? null, true);
  emit();
  if (u) void syncNow();
  return true;
}
export const getUser = () => user;
export function useUser(): { user: User | null; ready: boolean } {
  const u = useSyncExternalStore(
    subscribe,
    () => user,
    () => null,
  );
  const r = useSyncExternalStore(
    subscribe,
    () => ready,
    () => false,
  );
  return { user: u, ready: r };
}
export const getSyncError = () => syncState.error;
export function useSync() {
  return useSyncExternalStore(
    subscribe,
    () => syncState,
    () => syncState,
  );
}

class Stale extends Error {}

type Table = "projects" | "experiments";
type Item = { id: string; name: string; updatedAt: string };

async function syncTable<T extends Item>(
  table: Table,
  local: Record<string, T>,
  put: (v: T) => void,
  drop: (id: string) => void,
) {
  const lab = getLab();
  const u = user;
  if (!u) return;
  /** Stops at once if the signed-in person changed while a request was in flight. */
  const same = () => {
    if (user?.id !== u.id || getScope() !== u.id) throw new Stale();
  };
  const gone = Object.entries(lab.tombstones)
    .filter(([, t]) => t === table)
    .map(([id]) => id);
  if (gone.length) {
    const { error } = await supabase.from(table).delete().in("id", gone);
    if (error) throw error;
    same();
    clearTombstones(gone);
  }
  const { data: remote, error } = await supabase
    .from(table)
    .select("id, data, updated_at")
    .eq("owner_id", u.id);
  if (error) throw error;
  same();
  const remoteById = new Map((remote ?? []).map((r) => [r.id, r]));
  const stamped: Record<string, string> = {};
  for (const item of Object.values(local)) {
    const r = remoteById.get(item.id);
    if (!r) {
      if (lab.synced[item.id]) {
        drop(item.id); // removed on another device
        continue;
      }
    } else if (new Date(r.updated_at).getTime() >= new Date(item.updatedAt).getTime()) {
      if (new Date(r.updated_at).getTime() > new Date(item.updatedAt).getTime())
        put(r.data as unknown as T);
      stamped[item.id] = r.updated_at;
      continue;
    }
    const { error: upErr } = await supabase.from(table).upsert({
      id: item.id,
      owner_id: u.id,
      name: item.name.slice(0, 200),
      data: item as unknown as NonNullable<Json>,
      updated_at: item.updatedAt,
    });
    if (upErr) throw upErr;
    same();
    stamped[item.id] = item.updatedAt;
  }
  for (const r of remote ?? []) {
    if (!local[r.id] && !gone.includes(r.id)) {
      put(r.data as unknown as T);
      stamped[r.id] = r.updated_at;
    }
  }
  markSynced(Object.keys(stamped), stamped);
}

function explainSync(e: unknown): string {
  const err = e as { code?: string; message?: string; status?: number } | null;
  const text = `${err?.code ?? ""} ${err?.message ?? ""}`.toLowerCase();
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return "Offline. Changes stay in this browser and sync when you are back online.";
  if (/fetch|network|timeout/.test(text))
    return "The storage service could not be reached. Your work is still saved in this browser. Try Sync now in a moment.";
  if (/jwt|401|not authenticated|session/.test(text))
    return "Your session ended, so nothing was synced. Sign in again. Your work is still saved in this browser.";
  if (/42501|row-level|permission/.test(text))
    return "The storage service refused one item, so sync stopped. Your work is still saved in this browser.";
  if (/too large|413|payload/.test(text))
    return "One item is too large to sync. Export it as a file to keep a copy. Your work is still saved in this browser.";
  return "Sync failed. Your work is still saved in this browser.";
}

let queued = false;
/** Two-way sync of this browser's work with the signed-in person's private storage. */
export async function syncNow(): Promise<void> {
  if (!user) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    syncState = {
      busy: false,
      error: "Offline. Changes stay in this browser and sync when you are back online.",
    };
    emit();
    return;
  }
  if (syncState.busy) {
    queued = true;
    return;
  }
  syncState = { busy: true };
  emit();
  try {
    const lab = getLab();
    await syncTable<Project>(
      "projects",
      lab.projects,
      (p) => putProject(p),
      (id) => {
        const { [id]: _g, ...rest } = getLab().projects;
        replaceProjects(rest);
      },
    );
    await syncTable<Experiment>(
      "experiments",
      getLab().experiments,
      (e) => putExperiment(e, false),
      (id) => dropExperimentLocal(id),
    );
    syncState = { busy: false, at: new Date().toISOString() };
  } catch (e) {
    if (e instanceof Stale) return;
    console.error("sync failed", e);
    syncState = { busy: false, error: explainSync(e) };
  }
  emit();
  if (queued) {
    queued = false;
    void syncNow();
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function scheduleSync() {
  if (!user) return;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), 2500);
}

export async function shareProject(id: string): Promise<string> {
  if (!user) throw new Error("Sign in to create a share link.");
  await syncNow();
  if (syncState.error) throw new Error(syncState.error);
  const t = token();
  const { data, error } = await supabase
    .from("projects")
    .update({ share_token: t })
    .eq("id", id)
    .select("id");
  if (error || !data?.length)
    throw new Error(
      "The share link could not be created because this agent is not in your account storage yet. Press Sync now in My work and try again.",
    );
  updateProject(id, (p) => ({ ...p, shareToken: t }));
  return t;
}

export async function unshareProject(id: string) {
  const { error } = await supabase.from("projects").update({ share_token: null }).eq("id", id);
  if (error) throw new Error("The share link could not be revoked.");
  updateProject(id, (p) => {
    const { shareToken: _s, ...rest } = p;
    return rest;
  });
}

export async function fetchShared(t: string): Promise<Project | null> {
  const { data, error } = await supabase.rpc("get_shared_project", { _token: t });
  if (error) throw new Error("This shared agent could not be loaded.");
  const row = data as { data?: unknown } | null;
  if (!row?.data) return null;
  const parsed = ProjectSchema.safeParse(row.data);
  if (!parsed.success) throw new Error("This shared agent is damaged and could not be opened.");
  return parsed.data as Project;
}

export async function inviteToExperiment(id: string): Promise<string> {
  if (!user) throw new Error("Sign in to invite your team.");
  await syncNow();
  if (syncState.error) throw new Error(syncState.error);
  const t = token();
  const { data, error } = await supabase
    .from("experiments")
    .update({ invite_token: t })
    .eq("id", id)
    .select("id");
  if (error || !data?.length)
    throw new Error(
      "The invite link could not be created because this experiment is not in your account storage yet. Press Sync now in My work and try again.",
    );
  updateExperiment(id, (e) => ({ ...e, inviteToken: t }));
  return t;
}

/** Turns the link off so nobody new can join. People who already joined keep their access. */
export async function revokeInvite(id: string) {
  const { error } = await supabase.from("experiments").update({ invite_token: null }).eq("id", id);
  if (error) throw new Error("The invite link could not be revoked.");
  updateExperiment(id, (e) => {
    const { inviteToken: _t, ...rest } = e;
    return rest;
  });
}

/** Removes one teammate's access. Results they already recorded stay until the owner deletes them. */
export async function removeMember(experimentId: string, userId: string) {
  const { data, error } = await supabase
    .from("experiment_members")
    .delete()
    .eq("experiment_id", experimentId)
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) throw new Error("This teammate could not be removed.");
}

export async function joinExperiment(t: string, displayName: string): Promise<string> {
  const { data, error } = await supabase.rpc("join_experiment", {
    _token: t,
    _display_name: displayName,
  });
  if (error || !data) throw new Error("This invite is not valid, or it was revoked.");
  return data;
}

export async function fetchExperiment(
  id: string,
): Promise<{ experiment: Experiment; ownerId: string } | null> {
  const { data, error } = await supabase
    .from("experiments")
    .select("data, owner_id")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return { experiment: data.data as unknown as Experiment, ownerId: data.owner_id };
}

export async function fetchJoined(): Promise<{ id: string; name: string; updatedAt: string }[]> {
  if (!user) return [];
  const { data, error } = await supabase
    .from("experiments")
    .select("id, name, updated_at, owner_id")
    .neq("owner_id", user.id)
    .order("updated_at", { ascending: false });
  if (error) throw new Error("Experiments shared with you could not be loaded.");
  return (data ?? []).map((r) => ({ id: r.id, name: r.name, updatedAt: r.updated_at }));
}

export type Entry = { id: string; userId: string; at: string } & (
  { kind: "trial"; payload: Trial } | { kind: "review"; payload: Review }
);

export async function fetchEntries(experimentId: string): Promise<Entry[]> {
  const { data, error } = await supabase
    .from("experiment_entries")
    .select("id, user_id, kind, payload, created_at")
    .eq("experiment_id", experimentId)
    .order("created_at");
  if (error) throw new Error("Team results could not be loaded.");
  return (data ?? []).map(
    (r) =>
      ({
        id: r.id,
        userId: r.user_id,
        at: r.created_at,
        kind: r.kind,
        payload: r.payload,
      }) as unknown as Entry,
  );
}

export async function addEntry(
  experimentId: string,
  kind: "trial" | "review",
  payload: Trial | Review,
) {
  const { error } = await supabase.from("experiment_entries").insert({
    experiment_id: experimentId,
    kind,
    payload: payload as unknown as NonNullable<Json>,
  });
  if (error) throw new Error("This result could not be saved. The invite may have been revoked.");
}

export async function deleteEntry(id: string) {
  const { error } = await supabase.from("experiment_entries").delete().eq("id", id);
  if (error) throw new Error("This result could not be deleted.");
}

export async function fetchMembers(
  experimentId: string,
): Promise<{ userId: string; name: string }[]> {
  const { data, error } = await supabase
    .from("experiment_members")
    .select("user_id, display_name")
    .eq("experiment_id", experimentId);
  if (error) throw new Error("The team list could not be loaded.");
  return (data ?? []).map((m) => ({ userId: m.user_id, name: m.display_name }));
}

export async function leaveExperiment(experimentId: string) {
  if (!user) return;
  const { error } = await supabase
    .from("experiment_members")
    .delete()
    .eq("experiment_id", experimentId)
    .eq("user_id", user.id);
  if (error) throw new Error("Leaving did not work. Try again.");
}
