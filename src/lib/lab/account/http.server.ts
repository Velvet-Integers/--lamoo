import { Failure, digest, env } from "../connect/guard.server";
import { sessionUser, type Ctx, type SessionUser, type Store } from "./auth.server";

export const PRODUCTION_ORIGIN = "https://lamoo.app";
const LOCAL = ["http://localhost:8080", "http://127.0.0.1:8080"];
export const COOKIE = "__Host-qqq_sid";

/** Exact origins that may use accounts: production, hosted test origins named by the server, and the local dev server. */
export function trustedOrigins(
  extra = env("LAB_TRUSTED_ORIGINS"),
  dev: boolean = import.meta.env.DEV,
): Set<string> {
  const out = new Set([PRODUCTION_ORIGIN]);
  for (const raw of extra.split(",")) {
    const s = raw.trim();
    try {
      const u = new URL(s);
      if (u.protocol === "https:" && u.origin === s) out.add(s);
    } catch {
      /* not an origin */
    }
  }
  if (dev) LOCAL.forEach((o) => out.add(o));
  return out;
}

/** State changes must come from a page on a trusted origin; anything else is refused before any work. */
export function requireOrigin(req: Request, allowed = trustedOrigins()): string {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (!origin || !allowed.has(origin) || (site !== null && site !== "same-origin"))
    throw new Failure("Accounts are not available from this address.", 403);
  return origin;
}

/** For reads, which browsers send without an Origin header. Null means the page is not on a trusted origin. */
export function pageOrigin(req: Request, allowed = trustedOrigins()): string | null {
  const origin = req.headers.get("origin");
  if (origin) return allowed.has(origin) ? origin : null;
  if (req.headers.get("sec-fetch-site") === "cross-site") return null;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  for (const o of allowed) if (new URL(o).host === host) return o;
  return null;
}

export function readCookie(req: Request, name = COOKIE): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

/**
 * HttpOnly, Secure, host-only. Lax on the production site and locally; the hosted preview runs
 * inside a frame, where only a partitioned SameSite=None cookie is kept.
 */
export function sessionCookie(origin: string | null, token: string, maxAge: number): string {
  const framed = origin !== null && origin !== PRODUCTION_ORIGIN && !LOCAL.includes(origin);
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; Max-Age=${maxAge}; ${framed ? "SameSite=None; Partitioned" : "SameSite=Lax"}`;
}

export const clientKey = async (req: Request) => {
  const ip =
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "";
  return ip ? (await digest("qqq-wallet:" + ip)).slice(0, 32) : "";
};

export function context(store: Store, origin: string): Ctx {
  return { store, origin, operatorWallet: env("LAB_OPERATOR_WALLET") };
}

export async function requestUser(store: Store, req: Request): Promise<SessionUser | null> {
  const token = readCookie(req);
  if (!token) return null;
  return sessionUser(context(store, PRODUCTION_ORIGIN), token);
}

/** The optional tab identity is a guard only. A match never grants access. */
export function checkAccount(req: Request, user: SessionUser | null) {
  const expected = req.headers.get("x-lab-account");
  if (expected !== null && expected !== (user?.id ?? "guest"))
    throw new Failure("The signed-in wallet changed. Reload the page and try again.", 409);
}
