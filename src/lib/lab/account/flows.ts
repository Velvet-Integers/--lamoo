import { supabase } from "@/integrations/supabase/client";
import { applyAccount, getUser, signOutAccount, type Account } from "../cloud";
import { call } from "./client";
import { encodeSignature, type Intent } from "./siws";
import { listWallets, watchWallets, type Connected } from "./wallets";

export type Proof = { nonce: string; signature: string };

/** Fetches a single-use message from the server and has the wallet sign exactly that text. */
export async function proofFor(w: Connected, intent: Intent, subject?: string): Promise<Proof> {
  const c = await call<{ nonce: string; message: string }>("challenge", {
    address: w.address,
    intent,
    ...(subject ? { subject } : {}),
  });
  return { nonce: c.nonce, signature: encodeSignature(await w.sign(c.message)) };
}

let stopWatching: (() => void) | undefined;
let notify: (reason: string) => void = () => undefined;
/** Lets the page say why the session ended when the wallet changed. */
export function onWalletSignOut(fn: (reason: string) => void) {
  notify = fn;
}
/** While this wallet stays connected, switching its account, locking or disconnecting it ends the session. */
function follow(w: Pick<Connected, "watch">, account: Account) {
  stopWatching?.();
  stopWatching = w.watch((address) => {
    if (
      address === account.address ||
      getUser()?.id !== account.id ||
      getUser()?.address !== account.address
    )
      return;
    stopWatching?.();
    stopWatching = undefined;
    void signOutAccount().then(
      () =>
        notify(
          address
            ? "The wallet switched to another account, so you were signed out."
            : "The wallet disconnected or locked, so you were signed out.",
        ),
      () => {
        if (getUser()?.address === account.address) applyAccount(null);
        notify(
          "Your wallet disconnected. The server could not confirm sign-out. Reconnect to the network and sign out on every device.",
        );
      },
    );
  });
}
export function stopFollowing() {
  stopWatching?.();
  stopWatching = undefined;
}

const PROVIDER_KEY = "qqq.provider";
/** Restore event listeners without reconnecting or asking for a signature. No session is created here. */
export function observeProvider(account: Account | null) {
  stopFollowing();
  if (!account) return;
  let name = "";
  try {
    name = sessionStorage.getItem(PROVIDER_KEY) ?? "";
  } catch {
    return;
  }
  if (!name) return;
  const find = () => {
    const option = listWallets().find((w) => w.name === name);
    if (!option) return false;
    follow({ watch: (cb) => option.watch(account.address, cb) }, account);
    return true;
  };
  if (!find()) {
    const off = watchWallets(find);
    const timer = window.setTimeout(find, 1100);
    stopWatching = () => {
      off();
      clearTimeout(timer);
    };
  }
}
function opened(w: Connected, user: Account): Account {
  try {
    sessionStorage.setItem(PROVIDER_KEY, w.name);
  } catch {
    /* provider hints are optional */
  }
  applyAccount(user);
  follow(w, user);
  return user;
}

export async function signInWith(w: Connected): Promise<Account> {
  const { user } = await call<{ user: Account }>("sign-in", await proofFor(w, "sign-in"));
  return opened(w, user);
}

/** The earlier email or Google session kept by this browser, if one is still valid. */
export async function legacyToken(): Promise<string | null> {
  try {
    return (await supabase.auth.getSession()).data.session?.access_token ?? null;
  } catch {
    return null;
  }
}
/** Moves the earlier account to this wallet: same private id, same work. Needs the old session and a fresh signature. */
export async function migrateWith(w: Connected): Promise<Account> {
  const token = await legacyToken();
  if (!token) throw new Error("The earlier session in this browser is no longer valid.");
  const { user } = await call<{ user: Account }>("migrate", await proofFor(w, "migrate"), {
    Authorization: "Bearer " + token,
  });
  await supabase.auth.signOut().catch(() => undefined);
  return opened(w, user);
}

export async function registerRecovery(primary: Proof, recovery: Proof): Promise<Account> {
  const { user } = await call<{ user: Account }>("recovery-register", { primary, recovery });
  applyAccount(user);
  return user;
}
export async function revokeRecoveryWith(w: Connected): Promise<Account> {
  const { user } = await call<{ user: Account }>(
    "recovery-revoke",
    await proofFor(w, "recovery-revoke"),
  );
  applyAccount(user);
  return user;
}
export async function recoverWith(
  next: Connected,
  proofs: { recovery: Proof; next: Proof },
): Promise<Account> {
  const { user } = await call<{ user: Account }>("recover", proofs);
  return opened(next, user);
}
