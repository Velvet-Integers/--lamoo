import { z } from "zod";
import { money } from "./course";

const origin = "https://birdcall.network/v1/";
const model = "birdcall-auto";
const catalog = z.object({
  data: z
    .array(
      z.object({
        id: z.string(),
        birdcall: z.object({ available: z.boolean(), payments_open: z.boolean() }).optional(),
      }),
    )
    .max(1000),
});
const terms = z.object({
  x402Version: z.literal(2),
  resource: z.object({ url: z.literal(origin + "chat/completions") }),
  accepts: z.tuple([
    z.object({
      scheme: z.literal("exact"),
      network: z.literal("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"),
      asset: z.literal("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
      payTo: z.literal("DFJFPXidpNfLZuzN34ogVDyicUcHdEwtFw9tbhoWPWJE"),
      amount: z.string().regex(/^[1-9][0-9]{0,12}$/),
      maxTimeoutSeconds: z.number().int().positive().max(600),
      extra: z.object({
        splits: z.array(z.never()).max(0).optional(),
        ataCreationRequired: z.literal(false).optional(),
      }),
    }),
  ]),
  extensions: z.object({
    "birdcall-quote": z.object({ info: z.object({ model: z.literal(model) }) }),
  }),
});
export function quoteAmount(raw: string) {
  if (raw.length > 32768) throw Error("Quote too large.");
  const parsed = terms.parse(JSON.parse(atob(raw)));
  return money(Number(parsed.accepts[0].amount));
}
// Only a fixed public prompt is ever sent. No wallet library, credentials, signed header or payment retry.
export async function freeQuote() {
  const options: RequestInit = {
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(15000),
  };
  const list = await fetch(origin + "models", options);
  if (!list.ok) throw Error("Birdcall catalogue returned HTTP " + list.status + ".");
  const auto = catalog.parse(await list.json()).data.find((item) => item.id === model)?.birdcall;
  if (!auto?.available || !auto.payments_open)
    throw Error("Birdcall has no active automatic route accepting quotes.");
  const response = await fetch(origin + "chat/completions", {
    ...options,
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "Reply OK" }],
      max_tokens: 8,
    }),
  });
  const header = response.headers.get("payment-required");
  await response.body?.cancel();
  if (response.status !== 402 || !header)
    throw Error("Birdcall returned HTTP " + response.status + " without a usable price.");
  return quoteAmount(header);
}
