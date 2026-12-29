import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { Failure } from "../connect/guard.server";
import { ReviewSchema, TrialSchema } from "../types";
import type { SessionUser } from "./auth.server";
import { isAddress, shortAddress } from "./siws";

/**
 * Private workspace actions for the signed-in wallet account. Every action names its table and
 * checks ownership or membership here, as the server. This is never a general database gateway.
 */
const db = supabaseAdmin;
const uuid = z.string().uuid();
const table = z.enum(["projects", "experiments"]);
const hexToken = z.string().regex(/^[a-f0-9]{32,80}$/);
const role = z.enum(["contributor", "observer"]);
const MISSING = "This experiment was not found, or your account has no access to it.";

const ok = <T extends { error: { message: string; code?: string } | null }>(r: T): T => {
  if (r.error) throw new Error("workspace storage: " + r.error.message);
  return r;
};
function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

type Access = {
  id: string;
  ownerId: string;
  role: "owner" | "contributor" | "observer";
  name: string;
  data: Json;
  updatedAt: string;
};
async function access(experimentId: unknown, user: SessionUser): Promise<Access | null> {
  const id = uuid.safeParse(experimentId);
  if (!id.success) return null;
  const { data: e } = ok(
    await db
      .from("experiments")
      .select("id, owner_id, name, data, updated_at")
      .eq("id", id.data)
      .maybeSingle(),
  );
  if (!e) return null;
  const base = {
    id: e.id,
    ownerId: e.owner_id,
    name: e.name,
    data: e.data,
    updatedAt: e.updated_at,
  };
  if (e.owner_id === user.id) return { ...base, role: "owner" };
  const { data: m } = ok(
    await db
      .from("experiment_members")
      .select("role")
      .eq("experiment_id", e.id)
      .eq("user_id", user.id)
      .maybeSingle(),
  );
  if (!m) return null;
  return { ...base, role: m.role === "observer" ? "observer" : "contributor" };
}
async function need(experimentId: unknown, user: SessionUser, owner = false): Promise<Access> {
  const a = await access(experimentId, user);
  if (!a || (owner && a.role !== "owner")) throw new Failure(MISSING, 404);
  return a;
}
/** Members never receive the owner's invite link token. */
function forMember(data: Json): Json {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  const { inviteToken: _t, ...rest } = data as Record<string, Json | undefined>;
  return rest as Json;
}

const item = z.looseObject({
  id: uuid,
  name: z.string().max(400),
  updatedAt: z.string().datetime(),
});

export async function workspace(
  action: string,
  d: Record<string, unknown>,
  user: SessionUser,
): Promise<unknown> {
  switch (action) {
    case "sync-list": {
      const t = table.parse(d["table"]);
      const { data } = ok(await db.from(t).select("id, data, updated_at").eq("owner_id", user.id));
      return { rows: data ?? [] };
    }
    case "sync-put": {
      const t = table.parse(d["table"]);
      const it = item.parse(d["item"]);
      if (JSON.stringify(it).length > 2_900_000)
        throw new Failure(
          "This item is too large to sync. Export it as a file to keep a copy.",
          413,
        );
      const row = {
        name: it.name.slice(0, 200),
        data: it as unknown as NonNullable<Json>,
        updated_at: it.updatedAt,
      };
      const updated = ok(
        await db.from(t).update(row).eq("id", it.id).eq("owner_id", user.id).select("id"),
      );
      if (updated.data?.length) return { ok: true };
      const { error } = await db.from(t).insert({ id: it.id, owner_id: user.id, ...row });
      if (error?.code === "23505")
        throw new Failure("This item belongs to another account and was not changed.", 403);
      if (error) throw new Error("workspace storage: " + error.message);
      return { ok: true };
    }
    case "sync-delete": {
      const t = table.parse(d["table"]);
      const ids = z.array(uuid).min(1).max(500).parse(d["ids"]);
      ok(await db.from(t).delete().in("id", ids).eq("owner_id", user.id));
      return { ok: true };
    }
    case "share":
    case "invite-link": {
      const id = uuid.parse(d["id"]);
      const t = newToken();
      const r =
        action === "share"
          ? ok(
              await db
                .from("projects")
                .update({ share_token: t })
                .eq("id", id)
                .eq("owner_id", user.id)
                .select("id"),
            )
          : ok(
              await db
                .from("experiments")
                .update({ invite_token: t })
                .eq("id", id)
                .eq("owner_id", user.id)
                .select("id"),
            );
      if (!r.data?.length)
        throw new Failure(
          "The link could not be created because this item is not in your account storage yet. Press Sync now in My work and try again.",
          404,
        );
      return { token: t };
    }
    case "unshare": {
      ok(
        await db
          .from("projects")
          .update({ share_token: null })
          .eq("id", uuid.parse(d["id"]))
          .eq("owner_id", user.id),
      );
      return { ok: true };
    }
    case "invite-link-revoke": {
      ok(
        await db
          .from("experiments")
          .update({ invite_token: null })
          .eq("id", uuid.parse(d["id"]))
          .eq("owner_id", user.id),
      );
      return { ok: true };
    }
    case "join": {
      const t = hexToken.safeParse(d["token"]);
      const name =
        z
          .string()
          .max(80)
          .parse(d["name"] ?? "")
          .trim() || shortAddress(user.address);
      const { data: e } = t.success
        ? ok(
            await db
              .from("experiments")
              .select("id, owner_id")
              .eq("invite_token", t.data)
              .maybeSingle(),
          )
        : { data: null };
      if (!e) throw new Failure("This invite is not valid, or it was revoked.", 404);
      if (e.owner_id !== user.id)
        ok(
          await db
            .from("experiment_members")
            .upsert(
              { experiment_id: e.id, user_id: user.id, display_name: name, address: user.address },
              { onConflict: "experiment_id,user_id" },
            ),
        );
      return { id: e.id };
    }
    case "experiment": {
      const a = await access(d["id"], user);
      if (!a) return { experiment: null };
      return { experiment: a.role === "owner" ? a.data : forMember(a.data), role: a.role };
    }
    case "joined": {
      const { data: mine } = ok(
        await db.from("experiment_members").select("experiment_id, role").eq("user_id", user.id),
      );
      const ids = (mine ?? []).map((m) => m.experiment_id);
      if (!ids.length) return { rows: [] };
      const { data } = ok(
        await db
          .from("experiments")
          .select("id, name, updated_at")
          .in("id", ids)
          .neq("owner_id", user.id)
          .order("updated_at", { ascending: false }),
      );
      const roles = new Map((mine ?? []).map((m) => [m.experiment_id, m.role]));
      return {
        rows: (data ?? []).map((e) => ({
          id: e.id,
          name: e.name,
          updatedAt: e.updated_at,
          role: roles.get(e.id) ?? "contributor",
        })),
      };
    }
    case "entries": {
      const a = await need(d["id"], user);
      const { data } = ok(
        await db
          .from("experiment_entries")
          .select("id, user_id, kind, payload, created_at")
          .eq("experiment_id", a.id)
          .order("created_at"),
      );
      return {
        rows: (data ?? []).map((r) => ({
          id: r.id,
          mine: r.user_id === user.id,
          at: r.created_at,
          kind: r.kind,
          payload: r.payload,
        })),
      };
    }
    case "entry-add": {
      const a = await need(d["id"], user);
      if (a.role === "observer")
        throw new Failure("Observers can view this experiment but cannot record results.", 403);
      const kind = z.enum(["trial", "review"]).parse(d["kind"]);
      const payload =
        kind === "trial" ? TrialSchema.parse(d["payload"]) : ReviewSchema.parse(d["payload"]);
      ok(
        await db.from("experiment_entries").insert({
          experiment_id: a.id,
          user_id: user.id,
          kind,
          payload: payload as unknown as NonNullable<Json>,
        }),
      );
      return { ok: true };
    }
    case "entry-delete": {
      const id = uuid.parse(d["id"]);
      const { data: entry } = ok(
        await db
          .from("experiment_entries")
          .select("id, user_id, experiment_id")
          .eq("id", id)
          .maybeSingle(),
      );
      const a = entry ? await access(entry.experiment_id, user) : null;
      if (!entry || !a || (entry.user_id !== user.id && a.role !== "owner"))
        throw new Failure("This result could not be deleted.", 404);
      ok(await db.from("experiment_entries").delete().eq("id", id));
      return { ok: true };
    }
    case "members": {
      const a = await need(d["id"], user);
      const { data } = ok(
        await db
          .from("experiment_members")
          .select("user_id, display_name, role, address, joined_at")
          .eq("experiment_id", a.id)
          .order("joined_at"),
      );
      return {
        role: a.role,
        rows: (data ?? []).map((m) => ({
          // Only the owner gets the handle needed to remove someone.
          ...(a.role === "owner" ? { id: m.user_id } : {}),
          name: m.display_name,
          role: m.role,
          address: m.address,
          you: m.user_id === user.id,
        })),
      };
    }
    case "member-remove": {
      const a = await need(d["id"], user, true);
      const member = uuid.parse(d["member"]);
      const r = ok(
        await db
          .from("experiment_members")
          .delete()
          .eq("experiment_id", a.id)
          .eq("user_id", member)
          .select("user_id"),
      );
      if (!r.data?.length) throw new Failure("This teammate could not be removed.", 404);
      ok(
        await db
          .from("experiment_invites")
          .update({ revoked_at: new Date().toISOString() })
          .eq("experiment_id", a.id)
          .eq("accepted_by", member)
          .is("revoked_at", null),
      );
      return { ok: true };
    }
    case "leave": {
      const id = uuid.parse(d["id"]);
      ok(
        await db.from("experiment_members").delete().eq("experiment_id", id).eq("user_id", user.id),
      );
      ok(
        await db
          .from("experiment_invites")
          .update({ revoked_at: new Date().toISOString() })
          .eq("experiment_id", id)
          .eq("accepted_by", user.id)
          .is("revoked_at", null),
      );
      return { ok: true };
    }
    case "invite-create": {
      const address = d["address"];
      if (!isAddress(address)) throw new Failure("Enter a valid Solana wallet address.", 400);
      if (address === user.address)
        throw new Failure("That is your own wallet. You already own this experiment.", 400);
      const r = role.parse(d["role"] ?? "contributor");
      const id = uuid.safeParse(d["id"]);
      const { data: e } = id.success
        ? ok(
            await db
              .from("experiments")
              .select("id")
              .eq("id", id.data)
              .eq("owner_id", user.id)
              .maybeSingle(),
          )
        : { data: null };
      if (!e)
        throw new Failure(
          "The invitation could not be created because this experiment is not in your account storage yet. Press Sync now in My work and try again.",
          404,
        );
      const { data: already } = ok(
        await db
          .from("experiment_members")
          .select("user_id")
          .eq("experiment_id", e.id)
          .eq("address", address)
          .limit(1),
      );
      if (already?.length) throw new Failure("This wallet already has access.", 409);
      const { error } = await db
        .from("experiment_invites")
        .insert({ experiment_id: e.id, address, role: r, invited_by: user.id });
      if (error?.code === "23505")
        throw new Failure("This wallet already has an open invitation.", 409);
      if (error) throw new Error("workspace storage: " + error.message);
      return { ok: true };
    }
    case "invites": {
      const a = await need(d["id"], user, true);
      const { data } = ok(
        await db
          .from("experiment_invites")
          .select("id, address, role, created_at, accepted_at")
          .eq("experiment_id", a.id)
          .is("revoked_at", null)
          .is("declined_at", null)
          .order("created_at"),
      );
      return {
        rows: (data ?? []).map((i) => ({
          id: i.id,
          address: i.address,
          role: i.role,
          at: i.created_at,
          accepted: i.accepted_at !== null,
        })),
      };
    }
    case "invite-revoke": {
      const inviteId = uuid.parse(d["invite"]);
      const { data: inv } = ok(
        await db
          .from("experiment_invites")
          .select("id, experiment_id, accepted_by")
          .eq("id", inviteId)
          .is("revoked_at", null)
          .maybeSingle(),
      );
      if (!inv) throw new Failure("This invitation was not found.", 404);
      await need(inv.experiment_id, user, true);
      ok(
        await db
          .from("experiment_invites")
          .update({ revoked_at: new Date().toISOString() })
          .eq("id", inv.id),
      );
      if (inv.accepted_by)
        ok(
          await db
            .from("experiment_members")
            .delete()
            .eq("experiment_id", inv.experiment_id)
            .eq("user_id", inv.accepted_by),
        );
      return { ok: true };
    }
    case "invites-incoming": {
      const { data } = ok(
        await db
          .from("experiment_invites")
          .select("id, experiment_id, role, invited_by, created_at")
          .eq("address", user.address)
          .is("revoked_at", null)
          .is("declined_at", null)
          .is("accepted_at", null)
          .order("created_at", { ascending: false }),
      );
      const rows = data ?? [];
      if (!rows.length) return { rows: [] };
      const { data: exps } = ok(
        await db
          .from("experiments")
          .select("id, name")
          .in(
            "id",
            rows.map((r) => r.experiment_id),
          ),
      );
      const { data: from } = ok(
        await db
          .from("wallet_links")
          .select("user_id, address")
          .in(
            "user_id",
            rows.map((r) => r.invited_by),
          )
          .eq("kind", "primary")
          .is("revoked_at", null),
      );
      const names = new Map((exps ?? []).map((e) => [e.id, e.name]));
      const senders = new Map((from ?? []).map((l) => [l.user_id, l.address]));
      return {
        rows: rows.map((r) => ({
          id: r.id,
          name: names.get(r.experiment_id) ?? "",
          role: r.role,
          from: senders.get(r.invited_by) ?? null,
          at: r.created_at,
        })),
      };
    }
    case "invite-accept": {
      const inviteId = uuid.parse(d["invite"]);
      const name =
        z
          .string()
          .max(80)
          .parse(d["name"] ?? "")
          .trim() || shortAddress(user.address);
      // One atomic step: only the invited wallet's account can take a still-open invitation.
      const taken = ok(
        await db
          .from("experiment_invites")
          .update({ accepted_at: new Date().toISOString(), accepted_by: user.id })
          .eq("id", inviteId)
          .eq("address", user.address)
          .is("revoked_at", null)
          .is("declined_at", null)
          .is("accepted_at", null)
          .select("experiment_id, role"),
      );
      const inv = taken.data?.[0];
      if (!inv) throw new Failure("This invitation is no longer open for your wallet.", 404);
      ok(
        await db.from("experiment_members").upsert(
          {
            experiment_id: inv.experiment_id,
            user_id: user.id,
            display_name: name,
            address: user.address,
            role: inv.role,
          },
          { onConflict: "experiment_id,user_id" },
        ),
      );
      return { id: inv.experiment_id };
    }
    case "invite-decline": {
      const r = ok(
        await db
          .from("experiment_invites")
          .update({ declined_at: new Date().toISOString() })
          .eq("id", uuid.parse(d["invite"]))
          .eq("address", user.address)
          .is("revoked_at", null)
          .is("accepted_at", null)
          .is("declined_at", null)
          .select("id"),
      );
      if (!r.data?.length)
        throw new Failure("This invitation is no longer open for your wallet.", 404);
      return { ok: true };
    }
    default:
      throw new Failure("Unknown endpoint.", 404);
  }
}
