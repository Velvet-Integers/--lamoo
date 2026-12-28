import { z } from "zod";
import { signature } from "../experiments";
import { env, secret, external, remote, Failure, jsonHeaders } from "./guard.server";
const tx = z.string().regex(signature);
const number = z.number().int().nonnegative().safe();
const addr = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);

export async function history(raw: unknown) {
  const { address, limit } = z
    .object({ address: addr, limit: z.number().int().min(1).max(50).default(10) })
    .parse(raw);
  const url =
    "https://mainnet.helius-rpc.com/?api-key=" + encodeURIComponent(secret("HELIUS_API_KEY"));
  const data = await remote(
    "Helius",
    url,
    z.object({
      result: z
        .object({
          data: z.array(
            z.object({ signature: tx, slot: number, blockTime: number.nullable().optional() }),
          ),
        })
        .optional(),
      error: z.object({ code: z.number() }).optional(),
    }),
    {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransactionsForAddress",
        params: [
          address,
          {
            transactionDetails: "signatures",
            limit,
            sortOrder: "desc",
            commitment: "finalized",
            filters: { status: "succeeded" },
          },
        ],
      }),
    },
  );
  if (!data.result || data.error)
    throw new Failure("Helius history unavailable. Check the address and RPC plan.", 502);
  return { address, transactions: data.result.data };
}

const workflow = "https://api.github.com/repos/Velvet-Integers/--lamoo/actions/workflows/";
export async function dispatch(raw: unknown) {
  const d = z
    .discriminatedUnion("job", [
      z.object({ job: z.literal("replay"), signature: tx, confirm: z.literal(true) }),
      z.object({ job: z.literal("verify"), confirm: z.literal(true) }),
    ])
    .parse(raw);
  const file = d.job === "verify" ? "native.yml" : "experiments.yml";
  const url = workflow + file + "/dispatches";
  const body = await external("GitHub Actions", url, {
    method: "POST",
    headers: {
      ...jsonHeaders,
      Authorization: "Bearer " + secret("GITHUB_ACTIONS_TOKEN"),
      Accept: "application/vnd.github+json",
      "User-Agent": "QuestionMarkLab",
    },
    body: JSON.stringify({
      ref: "main",
      inputs: d.job === "verify" ? { source: "archive" } : { signature: d.signature },
    }),
  });
  const result = body
    ? z.object({ html_url: z.string().optional() }).safeParse(JSON.parse(body))
    : null;
  return {
    status: "queued",
    job: d.job,
    url:
      (result?.success && result.data.html_url) ||
      "https://github.com/Velvet-Integers/--lamoo/actions/workflows/" + file,
  };
}

const event = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\w.$ -]+$/);
export async function analytics(raw: unknown) {
  const { start, finish, days } = z
    .object({ start: event, finish: event, days: z.number().int().min(1).max(90).default(30) })
    .refine((d) => d.start !== d.finish)
    .parse(raw);
  const region = z.enum(["us", "eu"]).parse(secret("POSTHOG_REGION"));
  const id = z.string().regex(/^\d+$/).parse(secret("POSTHOG_PROJECT_ID"));
  // Count distinct people with a finish after their first start in the window. Only totals are returned.
  const query =
    "SELECT count(), countIf(last_finish > first_start) FROM (SELECT person_id, minIf(timestamp, event = '" +
    start +
    "') AS first_start, maxIf(timestamp, event = '" +
    finish +
    "') AS last_finish FROM events WHERE timestamp >= now() - INTERVAL " +
    days +
    " DAY AND event IN ('" +
    start +
    "','" +
    finish +
    "') AND person_id IS NOT NULL GROUP BY person_id HAVING countIf(event = '" +
    start +
    "') > 0)";
  const data = await remote(
    "PostHog",
    "https://" + region + ".posthog.com/api/projects/" + id + "/query/",
    z.object({ results: z.array(z.tuple([number, number])).min(1) }),
    {
      method: "POST",
      headers: { ...jsonHeaders, Authorization: "Bearer " + secret("POSTHOG_PERSONAL_API_KEY") },
      body: JSON.stringify({ query: { kind: "HogQLQuery", query } }),
    },
    35000,
  );
  const [started, completed] = data.results[0]!;
  return {
    start,
    finish,
    days,
    started,
    completed,
    incomplete: started - completed,
    completion: started ? completed / started : null,
  };
}

export const review = z
  .object({
    confirm: z.literal(true),
    name: z.string().trim().min(1).max(100),
    revision: z
      .string()
      .min(1)
      .max(80)
      .regex(/^[\w-]+$/),
    winner: z.enum(["A", "B", "C"]),
    title: z.string().trim().min(1).max(90),
    passed: number,
    failed: number,
    skipped: number,
  })
  .strict();
export async function automate(raw: unknown) {
  const { confirm: _, ...summary } = review.parse(raw);
  const url = new URL(secret("N8N_WEBHOOK_URL"));
  if (url.protocol !== "https:" || url.username || url.password || url.hash)
    throw new Failure("Configure an HTTPS n8n webhook without embedded credentials.", 503);
  const key = env("N8N_WEBHOOK_KEY");
  const deliveryId = crypto.randomUUID();
  await external("n8n", url.href, {
    method: "POST",
    headers: { ...jsonHeaders, ...(key ? { "X-Lab-Webhook-Key": key } : {}) },
    body: JSON.stringify({ event: "lab.winner.selected", deliveryId, summary }),
  });
  return { accepted: true, deliveryId };
}
const blockText = (text: string) => ({ type: "plain_text", text });
async function slack(method: "chat.postMessage" | "chat.update", body: object) {
  const result = await remote(
    "Slack",
    "https://slack.com/api/" + method,
    z.object({ ok: z.boolean(), ts: z.string().optional(), error: z.string().optional() }),
    {
      method: "POST",
      headers: { ...jsonHeaders, Authorization: "Bearer " + secret("SLACK_BOT_TOKEN") },
      body: JSON.stringify(body),
    },
    2600,
  );
  if (!result.ok)
    throw new Failure(
      "Slack did not accept this request. Check the channel and bot permissions.",
      502,
    );
  return result;
}
export async function sendReview(raw: unknown) {
  const d = review.parse(raw);
  secret("SLACK_SIGNING_SECRET");
  const title = [
    d.name,
    "Candidate " + d.winner + " · " + d.title,
    "Revision " + d.revision,
    d.passed + " checks passed · " + d.failed + " failed · " + d.skipped + " skipped",
    "Advisory review only. No automatic rollout.",
  ].join("\n");
  const result = await slack("chat.postMessage", {
    channel: secret("SLACK_CHANNEL_ID"),
    text: "??? · Review requested",
    unfurl_links: false,
    unfurl_media: false,
    blocks: [
      { type: "section", text: blockText(title) },
      {
        type: "actions",
        elements: ["Approve", "Request changes", "Reject"].map((t, i) => ({
          type: "button",
          action_id: "lab_review_" + i,
          text: blockText(t),
          value: d.revision,
        })),
      },
    ],
  });
  return { sent: true, timestamp: result.ts };
}
export async function signedSlack(headers: Headers, body: string) {
  const timestamp = headers.get("x-slack-request-timestamp") || "",
    sig = headers.get("x-slack-signature") || "";
  if (
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
    !/^v0=[0-9a-f]{64}$/.test(sig)
  )
    throw new Failure("Invalid Slack request", 401);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret("SLACK_SIGNING_SECRET")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(sig.slice(3).match(/../g)!, (b) => parseInt(b, 16));
  if (!(await crypto.subtle.verify("HMAC", key, bytes, enc.encode("v0:" + timestamp + ":" + body))))
    throw new Failure("Invalid Slack signature", 401);
  const payload = z
    .object({
      type: z.literal("block_actions"),
      channel: z.object({ id: z.string() }),
      user: z.object({ id: z.string().regex(/^[A-Z0-9]+$/) }),
      message: z.object({
        ts: z.string(),
        blocks: z.array(z.object({ text: z.object({ text: z.string() }).optional() })),
      }),
      actions: z
        .array(z.object({ action_id: z.enum(["lab_review_0", "lab_review_1", "lab_review_2"]) }))
        .length(1),
    })
    .parse(JSON.parse(new URLSearchParams(body).get("payload") || "{}"));
  const channel = secret("SLACK_CHANNEL_ID");
  const allowed = env("SLACK_REVIEWER_IDS")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (payload.channel.id !== channel || (allowed.length && !allowed.includes(payload.user.id)))
    throw new Failure("Reviewer not authorised", 403);
  const status = ["Approved", "Changes requested", "Rejected"][
    Number(payload.actions[0]!.action_id.slice(-1))
  ];
  await slack("chat.update", {
    channel,
    ts: payload.message.ts,
    text: "??? · " + status,
    blocks: [
      { type: "section", text: blockText(payload.message.blocks[0]?.text?.text || "Lab review") },
      { type: "section", text: blockText(status + " · " + payload.user.id) },
    ],
  });
  return new Response("", { status: 200 });
}
