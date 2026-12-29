import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AccountError, call, expectAccount } from "./account/client";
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
import { ProjectSchema, type Experiment, type Project, type Review, type Trial } from "./types";

/** The signed-in wallet account. The id is private and stable; the address is the primary wallet. */
export type Account = { id: string; address: string; recovery: string | null; operator: boolean };

let user: Account | null = null;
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
export function setUser(u: Account | null, sync = true): boolean {
  expectAccount(u?.id ?? null);
  ready = true;
  if ((u?.id ?? null) === (user?.id ?? null) && getScope() === (u?.id ?? null)) {
    user = u;
    emit();
    return false;
  }
  clearTimeout(timer);
  queued = false;
  user = u;
  syncState = { busy: false };
  setScope(u?.id ?? null, true);
  emit();
  if (u && sync) void syncNow();
  return true;
}
export const getUser = () => user;
export function useUser(): { user: Account | null; ready: boolean } {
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

// Only broadcast a change signal. The server must authenticate each tab.
const SESSION_SIGNAL = "qqq.session.changed";
let check = 0;
let applier: (u: Account | null, sync?: boolean) => void = (u, sync) => void setUser(u, sync);
/** The root layout registers how an account change clears private screens. */
export function bindAccount(fn: (u: Account | null, sync?: boolean) => void) {
  applier = fn;
}
/** Applies the account the server confirmed, or null after sign out. */
export function applyAccount(u: Account | null) {
  ++check;
  const switched = user?.id !== u?.id || user?.address !== u?.address;
  applier(u);
  if (!switched) return;
  try {
    window.localStorage.setItem(SESSION_SIGNAL, crypto.randomUUID());
  } catch {
    /* The visibility listener will recheck the session. */
  }
}

/** Never select a private cache from a browser hint or an unconfirmed response. */
export async function bootAccount() {
  const ticket = ++check;
  try {
    const result = await call<{ user: Account | null }>("session");
    if (ticket === check) applier(result.user);
  } catch {
    // A failed initial request opens the guest lab. Do not discard unsynced edits
    // on a transient connection failure during an already verified session.
    if (ticket === check && !user) applier(null);
  }
}

export function monitorAccount() {
  try {
    window.localStorage.removeItem("qqq.account");
  } catch {
    /* storage unavailable */
  }
  const changed = (e: StorageEvent) => {
    if (e.key !== SESSION_SIGNAL && e.key !== null) return;
    applier(null);
    void bootAccount();
  };
  const refresh = () => {
    if (document.visibilityState === "visible") void bootAccount();
  };
  window.addEventListener("storage", changed);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("pageshow", refresh);
  void bootAccount();
  return () => {
    ++check;
    window.removeEventListener("storage", changed);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("pageshow", refresh);
  };
}
/** Ends this session on the server, then removes the account's work from this browser. */
export async function signOutAccount(everywhere = false) {
  try {
    await call("sign-out", { everywhere });
  } catch (e) {
    if (!(e instanceof AccountError) || (e.status !== 401 && e.status !== 0)) throw e;
    if (e.status === 0)
      throw new Error("Sign out did not finish. Check your connection and try again.");
  }
  applyAccount(null);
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
    await call("sync-delete", { table, ids: gone });
    same();
    clearTombstones(gone);
  }
  const { rows: remote } = await call<{
    rows: { id: string; data: unknown; updated_at: string }[];
  }>("sync-list", { table });
  same();
  const remoteById = new Map(remote.map((r) => [r.id, r]));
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
    await call("sync-put", { table, item });
    same();
    stamped[item.id] = item.updatedAt;
  }
  for (const r of remote) {
    if (!local[r.id] && !gone.includes(r.id)) {
      put(r.data as unknown as T);
      stamped[r.id] = r.updated_at;
    }
  }
  markSynced(Object.keys(stamped), stamped);
}

function explainSync(e: unknown): string {
  const status = e instanceof AccountError ? e.status : -1;
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return "Offline. Changes stay in this browser and sync when you are back online.";
  if (status === 0)
    return "The storage service could not be reached. Your work is still saved in this browser. Try Sync now in a moment.";
  if (status === 401)
    return "Your session ended, so nothing was synced. Connect your wallet and sign in again. Your work is still saved in this browser.";
  if (status === 403)
    return "The storage service refused one item, so sync stopped. Your work is still saved in this browser.";
  if (status === 413)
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
  const syncing = user.id;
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
    if (user?.id !== syncing) return;
    await syncTable<Experiment>(
      "experiments",
      getLab().experiments,
      (e) => putExperiment(e, false),
      (id) => dropExperimentLocal(id),
    );
    if (user?.id !== syncing) return;
    syncState = { busy: false, at: new Date().toISOString() };
  } catch (e) {
    if (e instanceof Stale || user?.id !== syncing) return;
    if (e instanceof AccountError && (e.status === 401 || e.status === 409)) void bootAccount();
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

const said = (e: unknown, fallback: string) =>
  new Error(e instanceof AccountError && e.status >= 400 && e.status < 500 ? e.message : fallback);

export async function shareProject(id: string): Promise<string> {
  if (!user) throw new Error("Connect your wallet and sign in to create a share link.");
  await syncNow();
  if (syncState.error) throw new Error(syncState.error);
  const { token: t } = await call<{ token: string }>("share", { id }).catch((e: unknown) => {
    throw said(e, "The share link could not be created. Try again.");
  });
  updateProject(id, (p) => ({ ...p, shareToken: t }));
  return t;
}

export async function unshareProject(id: string) {
  await call("unshare", { id }).catch(() => {
    throw new Error("The share link could not be revoked.");
  });
  updateProject(id, (p) => {
    const { shareToken: _s, ...rest } = p;
    return rest;
  });
}

/** Public read of a shared agent by its link. Needs no account. */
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
  if (!user) throw new Error("Connect your wallet and sign in to invite your team.");
  await syncNow();
  if (syncState.error) throw new Error(syncState.error);
  const { token: t } = await call<{ token: string }>("invite-link", { id }).catch((e: unknown) => {
    throw said(e, "The invite link could not be created. Try again.");
  });
  updateExperiment(id, (e) => ({ ...e, inviteToken: t }));
  return t;
}

/** Turns the link off so nobody new can join. People who already joined keep their access. */
export async function revokeInvite(id: string) {
  await call("invite-link-revoke", { id }).catch(() => {
    throw new Error("The invite link could not be revoked.");
  });
  updateExperiment(id, (e) => {
    const { inviteToken: _t, ...rest } = e;
    return rest;
  });
}

/** Removes one teammate's access. Results they already recorded stay until the owner deletes them. */
export async function removeMember(experimentId: string, member: string) {
  await call("member-remove", { id: experimentId, member }).catch(() => {
    throw new Error("This teammate could not be removed.");
  });
}

export async function joinExperiment(t: string, displayName: string): Promise<string> {
  const { id } = await call<{ id: string }>("join", { token: t, name: displayName }).catch(
    (e: unknown) => {
      throw said(e, "This invite is not valid, or it was revoked.");
    },
  );
  return id;
}

export type TeamRole = "owner" | "contributor" | "observer";
export async function fetchExperiment(
  id: string,
): Promise<{ experiment: Experiment; role: TeamRole } | null> {
  const r = await call<{ experiment: Experiment | null; role?: TeamRole }>("experiment", {
    id,
  }).catch(() => null);
  return r?.experiment && r.role ? { experiment: r.experiment, role: r.role } : null;
}

export async function fetchJoined(): Promise<
  { id: string; name: string; updatedAt: string; role: TeamRole }[]
> {
  if (!user) return [];
  const { rows } = await call<{
    rows: { id: string; name: string; updatedAt: string; role: TeamRole }[];
  }>("joined", {}).catch(() => {
    throw new Error("Experiments shared with you could not be loaded.");
  });
  return rows;
}

export type Entry = { id: string; mine: boolean; at: string } & (
  { kind: "trial"; payload: Trial } | { kind: "review"; payload: Review }
);

export async function fetchEntries(experimentId: string): Promise<Entry[]> {
  const { rows } = await call<{ rows: Entry[] }>("entries", { id: experimentId }).catch(() => {
    throw new Error("Team results could not be loaded.");
  });
  return rows;
}

export async function addEntry(
  experimentId: string,
  kind: "trial" | "review",
  payload: Trial | Review,
) {
  await call("entry-add", { id: experimentId, kind, payload }).catch((e: unknown) => {
    throw said(e, "This result could not be saved. Your access may have been removed.");
  });
}

export async function deleteEntry(id: string) {
  await call("entry-delete", { id }).catch(() => {
    throw new Error("This result could not be deleted.");
  });
}

export type Member = {
  id?: string;
  name: string;
  role: "contributor" | "observer";
  address: string | null;
  you: boolean;
};
export async function fetchMembers(experimentId: string): Promise<Member[]> {
  const { rows } = await call<{ rows: Member[] }>("members", { id: experimentId }).catch(
    (e: unknown) => {
      // Not in account storage yet means nobody else can have access.
      if (e instanceof AccountError && e.status === 404) return { rows: [] };
      throw new Error("The team list could not be loaded.");
    },
  );
  return rows;
}

export async function leaveExperiment(experimentId: string) {
  if (!user) return;
  await call("leave", { id: experimentId }).catch(() => {
    throw new Error("Leaving did not work. Try again.");
  });
}

export type WalletInvite = {
  id: string;
  address: string;
  role: "contributor" | "observer";
  at: string;
  accepted: boolean;
};
/** Invites one exact wallet address. Only the account whose primary wallet is that address can accept. */
export async function inviteWallet(
  experimentId: string,
  address: string,
  role: "contributor" | "observer",
) {
  if (!user) throw new Error("Connect your wallet and sign in to invite your team.");
  await syncNow();
  if (syncState.error) throw new Error(syncState.error);
  await call("invite-create", { id: experimentId, address, role }).catch((e: unknown) => {
    throw said(e, "The invitation could not be created.");
  });
}
export async function fetchWalletInvites(experimentId: string): Promise<WalletInvite[]> {
  const { rows } = await call<{ rows: WalletInvite[] }>("invites", { id: experimentId }).catch(
    (e: unknown) => {
      if (e instanceof AccountError && e.status === 404) return { rows: [] };
      throw new Error("Invitations could not be loaded.");
    },
  );
  return rows;
}
export async function revokeWalletInvite(invite: string) {
  await call("invite-revoke", { invite }).catch(() => {
    throw new Error("The invitation could not be revoked.");
  });
}
export type IncomingInvite = {
  id: string;
  name: string;
  role: "contributor" | "observer";
  from: string | null;
  at: string;
};
export async function fetchIncomingInvites(): Promise<IncomingInvite[]> {
  if (!user) return [];
  const { rows } = await call<{ rows: IncomingInvite[] }>("invites-incoming", {}).catch(() => {
    throw new Error("Invitations for your wallet could not be loaded.");
  });
  return rows;
}
export async function acceptWalletInvite(invite: string, name: string): Promise<string> {
  const { id } = await call<{ id: string }>("invite-accept", { invite, name }).catch(
    (e: unknown) => {
      throw said(e, "The invitation could not be accepted.");
    },
  );
  return id;
}
export async function declineWalletInvite(invite: string) {
  await call("invite-decline", { invite }).catch((e: unknown) => {
    throw said(e, "The invitation could not be declined.");
  });
}
