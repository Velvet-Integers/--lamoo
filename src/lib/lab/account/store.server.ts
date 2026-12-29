import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Challenge, Link, Session, Store } from "./auth.server";
import type { Intent } from "./siws";

const fail = (error: { message: string } | null) => {
  if (error) throw new Error("account storage: " + error.message);
};
type LinkRow = { id: string; user_id: string; address: string; kind: string };
const link = (r: LinkRow): Link => ({
  id: r.id,
  userId: r.user_id,
  address: r.address,
  kind: r.kind === "recovery" ? "recovery" : "primary",
});

/** The private wallet tables. Only the server can reach them; browsers have no access at all. */
export const liveStore: Store = {
  async recentChallenges(address, ipHash, sinceIso) {
    const a = await supabaseAdmin
      .from("wallet_challenges")
      .select("nonce", { count: "exact", head: true })
      .eq("address", address)
      .gte("created_at", sinceIso);
    fail(a.error);
    if (!ipHash) return { address: a.count ?? 0, ip: 0 };
    const b = await supabaseAdmin
      .from("wallet_challenges")
      .select("nonce", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .gte("created_at", sinceIso);
    fail(b.error);
    return { address: a.count ?? 0, ip: b.count ?? 0 };
  },
  async addChallenge(c) {
    const { error } = await supabaseAdmin.from("wallet_challenges").insert({
      nonce: c.nonce,
      address: c.address,
      intent: c.intent,
      subject: c.subject,
      user_id: c.userId,
      origin: c.origin,
      message: c.message,
      ip_hash: c.ipHash,
      expires_at: c.expiresAt,
    });
    fail(error);
  },
  async takeChallenge(nonce, nowIso) {
    const { data, error } = await supabaseAdmin
      .from("wallet_challenges")
      .update({ consumed_at: nowIso })
      .eq("nonce", nonce)
      .is("consumed_at", null)
      .gt("expires_at", nowIso)
      .select("nonce, address, intent, subject, user_id, origin, message, expires_at");
    fail(error);
    const r = data?.[0];
    if (!r) return null;
    const c: Challenge = {
      nonce: r.nonce,
      address: r.address,
      intent: r.intent as Intent,
      subject: r.subject,
      userId: r.user_id,
      origin: r.origin,
      message: r.message,
      expiresAt: r.expires_at,
    };
    return c;
  },
  async linkByAddress(address) {
    const { data, error } = await supabaseAdmin
      .from("wallet_links")
      .select("id, user_id, address, kind")
      .eq("address", address)
      .is("revoked_at", null)
      .maybeSingle();
    fail(error);
    return data ? link(data) : null;
  },
  async linksOf(userId) {
    const { data, error } = await supabaseAdmin
      .from("wallet_links")
      .select("id, user_id, address, kind")
      .eq("user_id", userId)
      .is("revoked_at", null);
    fail(error);
    return (data ?? []).map(link);
  },
  async addLink(l) {
    const { error } = await supabaseAdmin
      .from("wallet_links")
      .insert({ user_id: l.userId, address: l.address, kind: l.kind });
    if (error?.code === "23505") return false;
    fail(error);
    return true;
  },
  async revokeLink(id) {
    const { error } = await supabaseAdmin
      .from("wallet_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id)
      .is("revoked_at", null);
    fail(error);
  },
  async replaceRecovery(previous, address) {
    // A conflict must leave the existing backup active. Match the old address
    // and rotate its id so a concurrent removal cannot revoke the new link.
    const { data, error } = await supabaseAdmin
      .from("wallet_links")
      .update({ address, id: crypto.randomUUID(), created_at: new Date().toISOString() })
      .eq("id", previous.id)
      .eq("kind", "recovery")
      .eq("user_id", previous.userId)
      .eq("address", previous.address)
      .is("revoked_at", null)
      .select("id")
      .maybeSingle();
    if (error?.code === "23505") return false;
    fail(error);
    return Boolean(data);
  },
  async replacePrimary(userId, address) {
    const { error } = await supabaseAdmin.rpc("wallet_replace_primary", {
      _user: userId,
      _address: address,
    });
    if (error?.code === "23505") return false;
    fail(error);
    return true;
  },
  async addSession(s) {
    const { error } = await supabaseAdmin.from("wallet_sessions").insert({
      token_hash: s.tokenHash,
      user_id: s.userId,
      address: s.address,
      expires_at: s.expiresAt,
    });
    fail(error);
  },
  async sessionByHash(tokenHash) {
    const { data, error } = await supabaseAdmin
      .from("wallet_sessions")
      .select("id, user_id, address, expires_at, revoked_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    fail(error);
    if (!data) return null;
    const s: Session = {
      id: data.id,
      userId: data.user_id,
      address: data.address,
      expiresAt: data.expires_at,
      revoked: data.revoked_at !== null,
    };
    return s;
  },
  async revokeSession(id) {
    const { error } = await supabaseAdmin
      .from("wallet_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id)
      .is("revoked_at", null);
    fail(error);
  },
  async revokeSessions(userId) {
    const { error } = await supabaseAdmin
      .from("wallet_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("revoked_at", null);
    fail(error);
  },
  async sweep(beforeIso) {
    await supabaseAdmin.from("wallet_challenges").delete().lt("created_at", beforeIso);
    await supabaseAdmin.from("wallet_sessions").delete().lt("expires_at", beforeIso);
  },
};
