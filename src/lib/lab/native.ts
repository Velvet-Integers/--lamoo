import { z } from "zod";
import { modulePattern, revision, type Port } from "@/lib/sol2lean/port";

export const repo = "https://github.com/Velvet-Integers/--lamoo";
export const serum = "msigmtwzgXJHj2ext4XJjCDmpbcMuufFb5cHuwg6Xdt";
export const survey = "Survey1111111111111111111111111111111111111";
const hex = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const n = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const stamp = z.string().datetime();
const proofSchema = z
  .object({
    program: id,
    module: z.string().regex(modulePattern),
    revision: z.literal(revision),
    lean: z.literal("4.36.0"),
    checkedAt: stamp,
    modelHash: hex,
    hashes: z.object({
      "Types.lean": hex,
      "Holes.lean": hex,
      "Validate.lean": hex,
      "Proofs.lean": hex,
    }),
    fields: n,
    checked: n,
    holes: n,
    uncovered: z.array(z.string()),
    status: z.enum(["checked", "no_theorems"]),
    theorems: z.array(
      z.object({
        name: z.string(),
        axioms: z.array(z.enum(["propext", "Classical.choice", "Quot.sound"])),
      }),
    ),
  })
  .refine(
    (p) =>
      p.checked === p.theorems.length &&
      (p.status === "checked") === p.checked > 0 &&
      new Set(p.theorems.map((t) => t.name)).size === p.checked &&
      p.theorems.every((t) => t.name.startsWith("Gen." + p.module + ".")) &&
      p.checked <= p.fields &&
      p.fields === p.checked + p.uncovered.length,
  );
const stats = z
  .object({
    transactions: n,
    skipped_missing: n,
    skipped_deployment: n,
    earlier: n,
    ab_match: n,
    ab_known_gap: n,
    lamports: n,
    fidelity: n,
    token_checked: n,
    token_balances: n,
    token_programs: z.string(),
    stubs: z.array(id),
  })
  .refine(
    (r) =>
      r.ab_match + r.ab_known_gap <= r.transactions &&
      r.fidelity <= r.transactions &&
      r.lamports <= r.transactions &&
      r.token_balances <= r.token_checked,
  );
const replaySchema = z
  .object({
    program: id,
    revision: z.literal(revision),
    origin: z.enum(["archive", "mainnet-beta"]),
    firstSlot: n,
    lastSlot: n,
    headSignature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/),
    signatures: n,
    rpcTransactions: n,
    deploymentSlot: n.nullable(),
    capturedAt: stamp,
    finishedAt: stamp,
    originalHash: hex,
    historyHash: hex,
    candidateHash: hex,
    baseline: stats,
    comparison: stats.optional(),
    reason: z.string().optional(),
    status: z.enum(["limited", "matched", "inconclusive", "differences"]),
  })
  .refine((r) => {
    if (
      r.originalHash === r.candidateHash ||
      r.firstSlot > r.lastSlot ||
      !r.signatures ||
      r.rpcTransactions > r.signatures ||
      (r.origin === "archive"
        ? r.rpcTransactions !== 0 || r.program !== serum
        : r.rpcTransactions < 1 || r.deploymentSlot === null)
    )
      return false;
    if (r.status === "inconclusive") return true;
    if (!r.comparison) return false;
    if (r.status === "differences") return true;
    return [r.baseline, r.comparison].every(
      (s) =>
        s.transactions > 0 &&
        s.transactions === r.baseline.transactions &&
        s.transactions + s.skipped_deployment === r.signatures &&
        !s.skipped_missing &&
        !s.earlier &&
        !s.ab_known_gap &&
        s.ab_match === s.transactions &&
        (r.status === "limited" ||
          (!s.stubs.length &&
            s.fidelity === s.transactions &&
            s.lamports === s.transactions &&
            s.token_balances === s.token_checked)),
    );
  });
const receipt = z
  .object({
    format: z.literal("lamoo.native.v1"),
    revision: z.literal(revision),
    proof: proofSchema.optional(),
    serum: proofSchema.optional(),
    replay: replaySchema.optional(),
  })
  .refine((r) =>
    r.serum
      ? r.proof?.program === survey &&
        r.proof.module === "SurveyDesk" &&
        r.serum.program === serum &&
        r.serum.module === "SerumMultisig" &&
        r.replay?.program === serum
      : !!(r.proof || r.replay) && (!r.proof || !r.replay || r.replay.program === r.proof.program),
  );
export type Receipt = z.infer<typeof receipt>;
export type Proof = z.infer<typeof proofSchema>;
export type HistoryReplay = z.infer<typeof replaySchema>;

export function parseReceipt(value: unknown) {
  const parsed = receipt.safeParse(value);
  if (!parsed.success)
    throw Error(
      "Incomplete or inconsistent native.json. Use a receipt from this version of the lab.",
    );
  return parsed.data;
}
export async function bindReceipt(value: unknown, program?: string, port?: Port) {
  const r = parseReceipt(value);
  if (!program || !port) {
    if (!r.serum)
      throw Error(
        "Choose the combined reference receipt here. Open your port to attach its individual report.",
      );
    return r;
  }
  const proof = r.serum?.program === program ? r.serum : r.proof;
  const replay = r.replay?.program === program ? r.replay : undefined;
  if (!proof && replay) return { ...r, replay };
  if (!proof || proof.program !== program || proof.module !== port.name)
    throw Error("The program or module differs from this port.");
  for (const [name, digest] of Object.entries(proof.hashes)) {
    const bytes = new TextEncoder().encode(port.files[name as keyof typeof proof.hashes]);
    const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (Array.from(sum, (b) => b.toString(16).padStart(2, "0")).join("") !== digest)
      throw Error(name + " differs from the files checked by Lean.");
  }
  const names = Array.from(
    port.files["Proofs.lean"]!.matchAll(/^theorem (\w+)/gm),
    (m) => "Gen." + port.name + "." + m[1],
  );
  if (
    proof.checked !== port.report.proofs.fields_with_theorem ||
    proof.fields !== port.report.proofs.fields ||
    proof.holes !== port.report.holes.length ||
    names.length !== proof.checked ||
    proof.theorems.some((t, i) => t.name !== names[i])
  )
    throw Error("The proof inventory differs from this port.");
  return { ...r, proof, serum: undefined, replay };
}

export async function runLocal(key: string, signal: AbortSignal, progress: (s: string) => void) {
  if (!/^[a-zA-Z0-9_-]{32}$/.test(key))
    throw Error("Paste the 32-character session key from the local runner.");
  const end = Date.now() + 75 * 60 * 1000;
  let method = "POST";
  while (Date.now() < end) {
    const res = await fetch("http://127.0.0.1:8765/run", {
      method,
      signal,
      headers: { "X-Lab-Key": key },
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    });
    if (res.status === 403)
      throw Error("Runner rejected this site or session key. Check the local terminal.");
    if (!res.ok) throw Error("Runner returned HTTP " + res.status);
    const v = await res.json();
    if (v.phase === "complete") return v.result as unknown;
    if (v.phase !== "running") throw Error("Run stopped. Check your local terminal for details.");
    progress(String(v.message).slice(0, 120));
    method = "GET";
    await new Promise((resolve) => window.setTimeout(resolve, 1800));
    signal.throwIfAborted();
  }
  throw Error("Polling ended after 75 minutes. Check your local receipt.");
}
