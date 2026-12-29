import { sha256 } from "@noble/hashes/sha2.js";
import { base58, base64urlnopad, hex } from "@scure/base";
import { Failure } from "../connect/guard.server";
import {
  CHAIN,
  PAIRED,
  addressBytes,
  buildMessage,
  decodeSignature,
  isAddress,
  parseMessage,
  requestId,
  statement,
  verifySignature,
  type Intent,
} from "./siws";

export type Link = { id: string; userId: string; address: string; kind: "primary" | "recovery" };
export type Challenge = {
  nonce: string;
  address: string;
  intent: Intent;
  subject: string | null;
  userId: string | null;
  origin: string;
  message: string;
  expiresAt: string;
};
export type Session = {
  id: string;
  userId: string;
  address: string;
  expiresAt: string;
  revoked: boolean;
};
export type Account = { id: string; address: string; recovery: string | null; operator: boolean };
export type SessionUser = Account & { sessionId: string };

/** Storage the sign-in logic needs. The live one talks to the private wallet tables as the server. */
export interface Store {
  recentChallenges(
    address: string,
    ipHash: string,
    sinceIso: string,
  ): Promise<{ address: number; ip: number }>;
  addChallenge(c: Challenge & { ipHash: string }): Promise<void>;
  /** Marks the challenge used and returns it, only if it was unused and unexpired. One winner. */
  takeChallenge(nonce: string, nowIso: string): Promise<Challenge | null>;
  linkByAddress(address: string): Promise<Link | null>;
  linksOf(userId: string): Promise<Link[]>;
  /** False when the address or the slot is already taken. */
  addLink(l: { userId: string; address: string; kind: Link["kind"] }): Promise<boolean>;
  revokeLink(id: string): Promise<void>;
  replaceRecovery(link: Link, address: string): Promise<boolean>;
  /** Ends the old primary link, adds the new one and ends every session, in one step. */
  replacePrimary(userId: string, address: string): Promise<boolean>;
  addSession(s: {
    tokenHash: string;
    userId: string;
    address: string;
    expiresAt: string;
  }): Promise<void>;
  sessionByHash(tokenHash: string): Promise<Session | null>;
  revokeSession(id: string): Promise<void>;
  revokeSessions(userId: string): Promise<void>;
  sweep(beforeIso: string): Promise<void>;
}

export const CHALLENGE_MS = 5 * 60_000;
export const PAIRED_CHALLENGE_MS = 10 * 60_000;
export const SESSION_MS = 7 * 24 * 60 * 60_000;
export const LIMIT = { windowMs: 5 * 60_000, perAddress: 8, perIp: 40 };

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const hashToken = (token: string) => hex.encode(sha256(new TextEncoder().encode(token)));
const iso = (ms: number) => new Date(ms).toISOString();

/** The operator is the exact primary wallet named by the server setting. No default, no client flag. */
export function isOperator(address: string, configured: string): boolean {
  return isAddress(configured) && configured === address;
}

function toAccount(links: Link[], operatorWallet: string): Account | null {
  const primary = links.find((l) => l.kind === "primary");
  if (!primary) return null;
  return {
    id: primary.userId,
    address: primary.address,
    recovery: links.find((l) => l.kind === "recovery")?.address ?? null,
    operator: isOperator(primary.address, operatorWallet),
  };
}

export type Ctx = { store: Store; origin: string; operatorWallet: string; now?: number };
const clock = (c: Ctx) => c.now ?? Date.now();

export async function issueChallenge(
  c: Ctx,
  input: { address: unknown; intent: unknown; subject?: unknown; ip: string },
  user: SessionUser | null,
): Promise<{ nonce: string; message: string; expiresAt: string }> {
  const { address, intent } = input;
  if (!isAddress(address)) throw new Failure("That is not a valid Solana address.", 400);
  const known = [
    "sign-in",
    "migrate",
    "recovery-register",
    "recovery-accept",
    "recovery-revoke",
    "recover",
    "recover-new-primary",
  ] as const;
  const it = known.find((k) => k === intent);
  if (!it) throw new Failure("Unknown request.", 400);
  const paired = PAIRED.includes(it);
  const subject = paired ? input.subject : null;
  if (paired && (!isAddress(subject) || subject === address))
    throw new Failure("Two different wallets are needed for this step.", 400);
  let userId: string | null = null;
  if (it === "recovery-register" || it === "recovery-revoke" || it === "recovery-accept") {
    if (!user) throw new Failure("Sign in with your primary wallet first.", 401);
    userId = user.id;
    if (it === "recovery-accept") {
      if (subject !== user.address)
        throw new Failure("This step must name your primary wallet.", 400);
    } else if (address !== user.address)
      throw new Failure("Use your primary wallet for this step.", 403);
  }
  const now = clock(c);
  const seen = await c.store.recentChallenges(address, input.ip, iso(now - LIMIT.windowMs));
  if (seen.address >= LIMIT.perAddress || (input.ip && seen.ip >= LIMIT.perIp))
    throw new Failure("Too many attempts. Wait a few minutes and try again.", 429);
  const nonce = base58.encode(random(32));
  const expiresAt = iso(now + (paired ? PAIRED_CHALLENGE_MS : CHALLENGE_MS));
  const url = new URL(c.origin);
  const message = buildMessage({
    domain: url.host,
    address,
    statement: statement(it, subject as string | null),
    uri: c.origin,
    chain: CHAIN,
    nonce,
    issuedAt: iso(now),
    expiresAt,
    requestId: requestId(it, subject as string | null),
  });
  await c.store.addChallenge({
    nonce,
    address,
    intent: it,
    subject: (subject as string | null) ?? null,
    userId,
    origin: c.origin,
    message,
    expiresAt,
    ipHash: input.ip,
  });
  if (Math.random() < 0.05) await c.store.sweep(iso(now - 60 * 60_000)).catch(() => undefined);
  return { nonce, message, expiresAt };
}

export type Proof = { nonce: unknown; signature: unknown };
const REFUSED = "This request expired, was already used, or does not match. Start again.";

/** Uses up one challenge and checks the signature over its exact stored bytes. */
async function prove(c: Ctx, proof: Proof, intent: Intent): Promise<Challenge> {
  const signature = decodeSignature(proof.signature);
  if (
    typeof proof.nonce !== "string" ||
    proof.nonce.length < 32 ||
    proof.nonce.length > 64 ||
    !signature
  )
    throw new Failure(REFUSED, 401);
  const now = clock(c);
  const ch = await c.store.takeChallenge(proof.nonce, iso(now));
  if (
    !ch ||
    ch.intent !== intent ||
    ch.origin !== c.origin ||
    new Date(ch.expiresAt).getTime() <= now
  )
    throw new Failure(REFUSED, 401);
  const f = parseMessage(ch.message);
  if (
    !f ||
    f.address !== ch.address ||
    f.nonce !== ch.nonce ||
    f.uri !== c.origin ||
    f.domain !== new URL(c.origin).host ||
    f.requestId !== requestId(intent, ch.subject) ||
    !addressBytes(ch.address)
  )
    throw new Failure(REFUSED, 401);
  if (!verifySignature(ch.message, signature, ch.address))
    throw new Failure("The signature does not match this wallet and message.", 401);
  return ch;
}

async function open(
  c: Ctx,
  userId: string,
  address: string,
): Promise<{ token: string; account: Account; maxAge: number }> {
  const token = base64urlnopad.encode(random(32));
  await c.store.addSession({
    tokenHash: hashToken(token),
    userId,
    address,
    expiresAt: iso(clock(c) + SESSION_MS),
  });
  const account = toAccount(await c.store.linksOf(userId), c.operatorWallet);
  if (!account || account.address !== address)
    throw new Failure("Sign-in did not finish. Try again.", 409);
  return { token, account, maxAge: Math.floor(SESSION_MS / 1000) };
}

export async function signIn(c: Ctx, proof: Proof) {
  const ch = await prove(c, proof, "sign-in");
  let link = await c.store.linkByAddress(ch.address);
  if (!link) {
    // First visit of this wallet: a new private id. A racing second request falls back to the first one's link.
    await c.store.addLink({ userId: crypto.randomUUID(), address: ch.address, kind: "primary" });
    link = await c.store.linkByAddress(ch.address);
  }
  if (!link) throw new Failure("Sign-in did not finish. Try again.", 409);
  if (link.kind !== "primary")
    throw new Failure(
      "This is a recovery wallet. It cannot sign in directly. Use account recovery with a new primary wallet.",
      403,
    );
  return open(c, link.userId, link.address);
}

/** Links a wallet to an existing account whose identity the caller has already verified. */
export async function migrate(c: Ctx, proof: Proof, verifiedUserId: string) {
  const ch = await prove(c, proof, "migrate");
  if ((await c.store.linksOf(verifiedUserId)).some((l) => l.kind === "primary"))
    throw new Failure("This account already has a wallet. Sign in with that wallet.", 409);
  if (await c.store.linkByAddress(ch.address))
    throw new Failure(
      "This wallet already has its own account here. Choose a wallet that has not signed in to ??? before.",
      409,
    );
  if (!(await c.store.addLink({ userId: verifiedUserId, address: ch.address, kind: "primary" })))
    throw new Failure("The wallet could not be linked. Try again.", 409);
  return open(c, verifiedUserId, ch.address);
}

export async function sessionUser(c: Ctx, token: string | null): Promise<SessionUser | null> {
  if (!token || token.length < 40 || token.length > 64) return null;
  const s = await c.store.sessionByHash(hashToken(token));
  if (!s || s.revoked || new Date(s.expiresAt).getTime() <= clock(c)) return null;
  const account = toAccount(await c.store.linksOf(s.userId), c.operatorWallet);
  // A session only lives while the wallet that opened it is still the account's primary wallet.
  if (!account || account.address !== s.address) return null;
  return { ...account, sessionId: s.id };
}

export async function registerRecovery(
  c: Ctx,
  user: SessionUser,
  proofs: { primary: Proof; recovery: Proof },
): Promise<Account> {
  const p = await prove(c, proofs.primary, "recovery-register");
  const r = await prove(c, proofs.recovery, "recovery-accept");
  if (
    p.userId !== user.id ||
    r.userId !== user.id ||
    p.address !== user.address ||
    p.subject !== r.address ||
    r.subject !== p.address ||
    r.address === p.address
  )
    throw new Failure("The two signatures do not belong together. Start again.", 401);
  const links = await c.store.linksOf(user.id);
  if (!links.some((l) => l.kind === "primary" && l.address === p.address))
    throw new Failure("Sign in with your primary wallet first.", 401);
  if (await c.store.linkByAddress(r.address))
    throw new Failure(
      "That wallet is already used by an account here. Choose a wallet that has never signed in to ???.",
      409,
    );
  const old = links.find((l) => l.kind === "recovery");
  const saved = old
    ? await c.store.replaceRecovery(old, r.address)
    : await c.store.addLink({ userId: user.id, address: r.address, kind: "recovery" });
  if (!saved) throw new Failure("The recovery wallet could not be saved. Try again.", 409);
  return (await account(c, user.id))!;
}

export async function revokeRecovery(c: Ctx, user: SessionUser, proof: Proof): Promise<Account> {
  const p = await prove(c, proof, "recovery-revoke");
  if (p.userId !== user.id || p.address !== user.address)
    throw new Failure("Use your primary wallet for this step.", 403);
  const old = (await c.store.linksOf(user.id)).find((l) => l.kind === "recovery");
  if (old) await c.store.revokeLink(old.id);
  return (await account(c, user.id))!;
}

/** Primary wallet lost: the recovery wallet and a new wallet both sign, then every old session ends. */
export async function recover(c: Ctx, proofs: { recovery: Proof; next: Proof }) {
  const r = await prove(c, proofs.recovery, "recover");
  const n = await prove(c, proofs.next, "recover-new-primary");
  if (r.subject !== n.address || n.subject !== r.address || r.address === n.address)
    throw new Failure("The two signatures do not belong together. Start again.", 401);
  const link = await c.store.linkByAddress(r.address);
  if (!link || link.kind !== "recovery")
    throw new Failure("This wallet is not registered as a recovery wallet.", 403);
  if (await c.store.linkByAddress(n.address))
    throw new Failure(
      "The new wallet is already used by an account here. Choose a wallet that has never signed in to ???.",
      409,
    );
  if (!(await c.store.replacePrimary(link.userId, n.address)))
    throw new Failure("Recovery did not finish. Nothing was changed. Try again.", 409);
  return open(c, link.userId, n.address);
}

export async function account(c: Ctx, userId: string): Promise<Account | null> {
  return toAccount(await c.store.linksOf(userId), c.operatorWallet);
}
