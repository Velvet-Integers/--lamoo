import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { Failure, env, limited, response } from "../connect/guard.server";
import {
  issueChallenge,
  migrate,
  recover,
  registerRecovery,
  revokeRecovery,
  sessionUser,
  signIn,
  type Account,
  type SessionUser,
} from "./auth.server";
import {
  checkAccount,
  clientKey,
  context,
  pageOrigin,
  readCookie,
  requireOrigin,
  sessionCookie,
} from "./http.server";
import { liveStore as store } from "./store.server";
import { workspace } from "./workspace.server";

const proof = z.object({ nonce: z.string().max(80), signature: z.string().max(120) });
const publicAccount = (a: Account) => ({
  id: a.id,
  address: a.address,
  recovery: a.recovery,
  operator: a.operator,
});

/** The earlier email or Google account: valid only with its own live session and a confirmed address. */
async function legacyUser(req: Request): Promise<string> {
  const token = req.headers.get("authorization")?.match(/^Bearer (\S{20,8192})$/)?.[1];
  const url = env("SUPABASE_URL"),
    key = env("SUPABASE_PUBLISHABLE_KEY");
  const refused = new Failure(
    "Your earlier session is no longer valid, so the account could not be moved.",
    401,
  );
  if (!token || token.split(".").length !== 3 || !url || !key) throw refused;
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getClaims(token);
  const sub = data?.claims?.sub;
  if (error || !sub) throw refused;
  const found = await supabaseAdmin.auth.admin.getUserById(sub);
  const u = found.data?.user;
  if (found.error || !u || u.id !== sub || !(u.email_confirmed_at || u.confirmed_at)) throw refused;
  return u.id;
}

function withCookie(r: Response, cookie: string) {
  r.headers.append("Set-Cookie", cookie);
  return r;
}

export async function handle(req: Request, action: string): Promise<Response> {
  try {
    if (req.method === "GET") {
      if (action !== "session") return response({ error: "No such read endpoint." }, 404);
      const origin = pageOrigin(req);
      const token = readCookie(req);
      if (!origin || !token) return response({ user: null });
      const user = await sessionUser(context(store, origin), token);
      const r = response({ user: user ? publicAccount(user) : null });
      return user ? r : withCookie(r, sessionCookie(origin, "", 0));
    }
    const origin = requireOrigin(req);
    if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
      throw new Failure("Expected application/json.", 415);
    const d = z
      .record(z.string(), z.unknown())
      .parse(JSON.parse((await limited(req, 3_200_000)) || "{}"));
    const c = context(store, origin);
    const token = readCookie(req);
    const user: SessionUser | null = token ? await sessionUser(c, token) : null;
    checkAccount(req, user);
    const opened = (s: { token: string; account: Account; maxAge: number }) =>
      withCookie(
        response({ user: publicAccount(s.account) }),
        sessionCookie(origin, s.token, s.maxAge),
      );

    switch (action) {
      case "challenge":
        return response(
          await issueChallenge(
            c,
            {
              address: d["address"],
              intent: d["intent"],
              subject: d["subject"],
              ip: await clientKey(req),
            },
            user,
          ),
        );
      case "sign-in":
        return opened(await signIn(c, proof.parse(d)));
      case "migrate": {
        const legacy = await legacyUser(req);
        return opened(await migrate(c, proof.parse(d), legacy));
      }
      case "recover":
        return opened(await recover(c, z.object({ recovery: proof, next: proof }).parse(d)));
    }
    if (!user) throw new Failure("Your session ended. Connect your wallet and sign in again.", 401);
    switch (action) {
      case "sign-out": {
        if (d["everywhere"] === true) await store.revokeSessions(user.id);
        else await store.revokeSession(user.sessionId);
        return withCookie(response({ ok: true }), sessionCookie(origin, "", 0));
      }
      case "recovery-register":
        return response({
          user: publicAccount(
            await registerRecovery(c, user, z.object({ primary: proof, recovery: proof }).parse(d)),
          ),
        });
      case "recovery-revoke":
        return response({ user: publicAccount(await revokeRecovery(c, user, proof.parse(d))) });
      default:
        return response(await workspace(action, d, user));
    }
  } catch (e) {
    if (e instanceof Failure) return response({ error: e.message }, e.status);
    if (e instanceof z.ZodError)
      return response(
        { error: "Check request field " + (e.issues[0]?.path.join(".") || "or format") + "." },
        400,
      );
    if (e instanceof SyntaxError) return response({ error: "Invalid JSON." }, 400);
    console.error("account request failed", action, e instanceof Error ? e.message : "unknown");
    return response(
      { error: "The account service could not finish this request. Try again." },
      500,
    );
  }
}
