import { sha256 } from "@noble/hashes/sha2.js";
import { base58, hex } from "@scure/base";
import { z } from "zod";
import type { VariantStats } from "../stats";
import { isAddress, verifySignature } from "./siws";

/**
 * Signed experiment reports. The content is serialised the same way every time, hashed, and the
 * hash is named in a short readable message the wallet signs off-chain. A valid signature proves
 * which wallet exported this exact content. It does not prove the results are correct.
 */
const num = z.number().finite().nullable();
const Metric = z.strictObject({
  variant: z.string().max(40),
  trials: z.number().int().min(0),
  completed: z.number().int().min(0),
  completionRate: num,
  accuracy: num,
  medianSeconds: num,
});
export const ReportSchema = z.strictObject({
  kind: z.literal("qqq.experiment-report"),
  version: z.literal(1),
  domain: z.string().min(1).max(200),
  experiment: z.strictObject({
    id: z.string().min(1).max(80),
    name: z.string().max(200),
    updatedAt: z.string().max(40),
  }),
  metrics: z.array(Metric).max(8),
  reviews: z
    .array(
      z.strictObject({
        variant: z.string().max(40),
        decision: z.string().max(20),
        at: z.string().max(40),
      }),
    )
    .max(8),
  counts: z.strictObject({ trials: z.number().int().min(0), reviews: z.number().int().min(0) }),
  issuedAt: z.string().max(40),
  signer: z.string().max(60),
});
export type Report = z.infer<typeof ReportSchema>;
export const SignedReportSchema = z.strictObject({
  type: z.literal("qqq.signed-report"),
  version: z.literal(1),
  report: ReportSchema,
  message: z.string().max(2000),
  signature: z.string().max(120),
});
export type SignedReport = z.infer<typeof SignedReportSchema>;

/** Deterministic JSON: object keys sorted at every level, no spaces. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(o)
        .sort()
        .filter((k) => o[k] !== undefined)
        .map((k) => JSON.stringify(k) + ":" + canonical(o[k]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value ?? null);
}
export const contentHash = (report: Report) =>
  hex.encode(sha256(new TextEncoder().encode(canonical(report))));

export function reportMessage(report: Report): string {
  return [
    `${report.domain} asks you to sign an experiment report with your Solana account:`,
    report.signer,
    "",
    "Signing shows that this wallet exported this exact report. It does not prove the results are correct. It is not a transaction, moves no funds and approves no tokens.",
    "",
    `Experiment: ${report.experiment.id}`,
    `Issued At: ${report.issuedAt}`,
    `Content SHA-256: ${contentHash(report)}`,
  ].join("\n");
}

export function buildReport(input: {
  domain: string;
  signer: string;
  experiment: { id: string; name: string; updatedAt: string };
  stats: VariantStats[];
  reviews: { variant: string; decision: string; at: string }[];
  counts: { trials: number; reviews: number };
  issuedAt: string;
}): Report {
  const n = (v: number | undefined) =>
    v == null || !Number.isFinite(v) ? null : Math.round(v * 1e6) / 1e6;
  return ReportSchema.parse({
    kind: "qqq.experiment-report",
    version: 1,
    domain: input.domain,
    experiment: {
      id: input.experiment.id,
      name: input.experiment.name,
      updatedAt: input.experiment.updatedAt,
    },
    metrics: input.stats.map((s) => ({
      variant: s.variant,
      trials: s.trials,
      completed: s.completed,
      completionRate: n(s.completionRate),
      accuracy: n(s.accuracy),
      medianSeconds: n(s.medianSeconds),
    })),
    reviews: input.reviews.map(({ variant, decision, at }) => ({ variant, decision, at })),
    counts: input.counts,
    issuedAt: input.issuedAt,
    signer: input.signer,
  });
}

export function sealReport(report: Report, signature: Uint8Array): SignedReport {
  return {
    type: "qqq.signed-report",
    version: 1,
    report,
    message: reportMessage(report),
    signature: base58.encode(signature),
  };
}

export type Verdict =
  | { ok: true; report: Report; hash: string }
  | { ok: false; reason: "format" | "content" | "signature"; detail: string; report?: Report };

/** Checks a signed report file with no server and no account. */
export function verifyReport(raw: unknown): Verdict {
  const parsed = SignedReportSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      reason: "format",
      detail: "This is not a signed ??? report file, or it is damaged.",
    };
  const { report, message, signature } = parsed.data;
  if (!isAddress(report.signer))
    return {
      ok: false,
      reason: "format",
      detail: "The signer is not a valid Solana address.",
      report,
    };
  if (reportMessage(report) !== message)
    return {
      ok: false,
      reason: "content",
      detail:
        "The report content was changed after it was signed. Its hash no longer matches the signed message.",
      report,
    };
  let bytes: Uint8Array;
  try {
    bytes = base58.decode(signature);
  } catch {
    return { ok: false, reason: "signature", detail: "The signature is not readable.", report };
  }
  if (!verifySignature(message, bytes, report.signer))
    return {
      ok: false,
      reason: "signature",
      detail:
        "The signature does not belong to this signer and report. It was changed, or another wallet signed it.",
      report,
    };
  return { ok: true, report, hash: contentHash(report) };
}
