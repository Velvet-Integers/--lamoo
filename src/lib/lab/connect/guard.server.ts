import { z } from "zod";
// Lovable project secret names are case-sensitive. Existing deployments may use
// the provider's display name. Explicit environment names always win.
const aliases = new Map([
  ["ANTHROPIC_API_KEY", "Claude"],
  ["BROWSERBASE_API_KEY", "BrowserBase"],
  ["HELIUS_API_KEY", "Helius"],
  ["NANGO_SECRET_KEY", "Nango"],
]);
export function env(key: string) {
  const value = process.env[key]?.trim();
  if (value) return value;
  const alias = aliases.get(key);
  return (alias && process.env[alias]?.trim()) || "";
}
export class Failure extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export function secret(key: string) {
  const s = env(key);
  if (!s) throw new Failure("Configuration required: " + key, 503);
  return s;
}
export const jsonHeaders = { "Content-Type": "application/json" };
export function response(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
export async function limited(r: Response | Request, limit = 2000000) {
  if (Number(r.headers.get("content-length")) > limit) throw new Failure("Payload too large", 413);
  const reader = r.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let n = 0,
    body = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    n += chunk.value.length;
    if (n > limit) {
      await reader.cancel();
      throw new Failure("Payload too large", 413);
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
  return body + decoder.decode();
}
export async function external(
  service: string,
  url: string,
  options: RequestInit = {},
  timeout = 16000,
  limit = 2000000,
) {
  const timer = AbortSignal.timeout(timeout);
  try {
    const r = await fetch(url, {
      ...options,
      signal: options.signal ? AbortSignal.any([options.signal, timer]) : timer,
      redirect: "error",
      cache: "no-store",
    });
    if (!r.ok) {
      await r.body?.cancel();
      throw new Failure(
        service + " returned HTTP " + r.status + ". Check permissions, input and quota.",
        r.status === 429 ? 429 : 502,
      );
    }
    return await limited(r, limit);
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure(service + (timer.aborted ? " timed out." : " could not be reached."), 502);
  }
}
export async function remote<T>(
  service: string,
  url: string,
  schema: z.ZodType<T>,
  options?: RequestInit,
  timeout?: number,
  limit?: number,
) {
  const raw = await external(service, url, options, timeout, limit);
  try {
    return schema.parse(JSON.parse(raw));
  } catch {
    throw new Failure(service + " returned an unexpected response.", 502);
  }
}
export async function digest(input: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export type Actor = { id: string; operator: boolean };
export async function actor(req: Request): Promise<Actor> {
  const token = req.headers.get("authorization")?.match(/^Bearer (\S{1,8192})$/)?.[1];
  if (!token) throw new Failure("Sign in or provide an API bearer key.", 401);
  const api = env("LAB_API_KEY");
  if (api.length >= 32 && (await digest(api)) === (await digest(token)))
    return { operator: true, id: "lab-service" };
  const base = env("SUPABASE_URL") || import.meta.env["VITE_SUPABASE_URL"];
  const key = env("SUPABASE_PUBLISHABLE_KEY") || import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!base || !key || token.split(".").length !== 3)
    throw new Failure("Invalid or expired session.", 401);
  let user;
  try {
    user = await remote(
      "Account",
      base.replace(/\/$/, "") + "/auth/v1/user",
      z.object({
        id: z.string().uuid(),
        email: z.string().optional(),
        email_confirmed_at: z.string().nullable().optional(),
      }),
      { headers: { apikey: key, authorization: "Bearer " + token } },
    );
  } catch {
    throw new Failure("Sign in again to use this connection.", 401);
  }
  return {
    id: user.id,
    operator: Boolean(
      user.email_confirmed_at &&
      user.email &&
      user.email.toLowerCase() === env("LAB_OPERATOR_EMAIL").toLowerCase(),
    ),
  };
}
export function operator(who: Actor) {
  if (!who.operator)
    throw new Failure(
      "This action uses private services. Ask the deployment operator to run it.",
      403,
    );
}
export function availability() {
  const yes = (...keys: string[]) => keys.every((k) => !!env(k));
  return {
    openai: yes("OPENAI_API_KEY") || yes("LOVABLE_API_KEY"),
    claude: yes("ANTHROPIC_API_KEY"),
    gemini: yes("GEMINI_API_KEY") || yes("LOVABLE_API_KEY"),
    nango: yes("NANGO_SECRET_KEY"),
    browserbase: yes("BROWSERBASE_API_KEY"),
    helius: yes("HELIUS_API_KEY"),
    posthog: yes("POSTHOG_PERSONAL_API_KEY", "POSTHOG_PROJECT_ID", "POSTHOG_REGION"),
    slack: yes("SLACK_BOT_TOKEN", "SLACK_CHANNEL_ID", "SLACK_SIGNING_SECRET"),
    n8n: yes("N8N_WEBHOOK_URL"),
    dispatch: yes("GITHUB_ACTIONS_TOKEN"),
  };
}
