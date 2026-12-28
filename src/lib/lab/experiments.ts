import { z } from "zod";
const hex = z.string().regex(/^[a-f0-9]{64}$/);
const n = z.number().int().nonnegative().safe();
const delta = z.object({
  kind: z.string(),
  step: n,
  account: z.string().nullable().optional(),
  expected: z.unknown(),
  actual: z.unknown(),
});
const observation = z
  .object({
    tool: z.object({ name: z.literal("solean"), version: z.string() }),
    case: z.object({
      name: z.string().min(1).max(180),
      hash: hex,
      programs: z.array(z.object({ name: z.string(), sha256: hex.optional() })),
    }),
    baseline: z.object({ name: z.literal("litesvm"), version: z.string() }),
    candidate: z.object({ name: z.literal("leanclient") }),
    config: z.object({
      cu_tolerance: n,
      ignore_cu: z.literal(false),
      ignore_logs: z.literal(false),
    }),
    steps: z.object({ executed: n, compared: n }),
    divergences: z.array(delta),
    tolerated: z.array(z.unknown()),
    verdict: z.object({ passed: z.boolean(), divergence_count: n, tolerated_count: n }),
  })
  .refine(
    (r) =>
      r.steps.compared > 0 &&
      r.steps.executed === r.steps.compared &&
      r.verdict.passed === (r.divergences.length === 0) &&
      r.verdict.divergence_count === r.divergences.length &&
      r.verdict.tolerated_count === r.tolerated.length,
  );
export const signature = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const history = z.object({
  signature: z.string().regex(signature),
  slot: n.nullable(),
  source: z.enum(["txlab", "recorded"]),
  agave: z.string(),
  scope: z.string(),
  evidence: hex,
  currentStateFallback: z.literal(false),
  verification: z.object({
    status: z.literal("PASS"),
    accountOverride: z.object({ attempted: z.literal(false) }),
    original: z.object({
      computeUnits: n,
      fee: z.string(),
      logs: n,
      endAccountStates: n,
      immediateTokenAmounts: n,
      instructionTrace: z.object({ instructions: n, status: z.string() }),
    }),
  }),
});
export const bundleSchema = z.object({
  files: z.record(z.string().min(1).max(200), z.string()),
  report: z.string().min(1).max(160000),
});
export type Bundle = z.infer<typeof bundleSchema>;
const meta = z.object({
  checked: z.string().datetime({ offset: true }),
  pins: z.record(z.string(), z.string().regex(/^[a-f0-9]{40}$/)),
});
export function decodeRun(raw: unknown) {
  const b = bundleSchema.extend({ format: z.literal("lamoo.experiments.v1") }).parse(raw);
  const keys = Object.keys(b.files);
  const cases = keys.filter((k) => /^case-\d+\.json$/.test(k)).sort();
  if (
    !cases.length ||
    cases.length > 64 ||
    keys.length !== cases.length + 2 ||
    !b.files["history.json"] ||
    !b.files["run.json"]
  )
    throw Error("Missing or unexpected evidence files.");
  const claims = b.report
    .trim()
    .split("\n")
    .map(
      (l) =>
        l.match(
          /^- CLAIM: [\w.-]+ matches the captured bytes \[evidence: sha256 ([\w.-]+) == [0-9a-f]{64}\]$/,
        )?.[1],
    );
  if (
    keys.length !== claims.length ||
    keys.some((k) => !claims.includes(k)) ||
    claims.some(
      (name, i) =>
        !b.report
          .trim()
          .split("\n")
          [i]?.startsWith("- CLAIM: " + name + " matches the captured bytes "),
    )
  )
    throw Error("Every file must have one digest claim.");
  return {
    bundle: b,
    observations: cases.map((k) => observation.parse(JSON.parse(b.files[k]!))),
    history: history.parse(JSON.parse(b.files["history.json"])),
    meta: meta.parse(JSON.parse(b.files["run.json"])),
  };
}
export type ExperimentRun = ReturnType<typeof decodeRun>;
type Kernel = {
  default: (a: { module_or_path: ArrayBuffer }) => Promise<void>;
  verify_bundle_json: (s: string, b: string, m: string) => string;
  version: () => string;
};
async function unpack(id: string) {
  const files = z
    .array(z.string().regex(/^[a-f0-9]{64}\.part$/))
    .max(10)
    .parse(await (await fetch("/proof-assets/" + id + ".json")).json());
  const bytes = await Promise.all(
    files.map(async (f) => (await fetch("/proof-assets/" + f)).arrayBuffer()),
  );
  const data = await new Response(
    new Blob(bytes).stream().pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== id) throw Error("Unexpected verification engine. Reload to retry.");
  return data;
}
let cached: Promise<Kernel> | undefined;
async function kernel() {
  const [js, wasm] = await Promise.all([
    unpack("1999e769551d63c88bccaa7442f0a39e974585bbc9ddc62e852fa53366ba5828"),
    unpack("6748c194bd6605bad1f3b4a7999507c2f95240ead0e544d28b95fc256a5e8089"),
  ]);
  const url = URL.createObjectURL(new Blob([js], { type: "text/javascript" }));
  try {
    const mod = (await import(/* @vite-ignore */ url)) as Kernel;
    await mod.default({ module_or_path: wasm });
    return mod;
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function verifyEvidence(b: Bundle) {
  const mod = await (cached ??= kernel().catch((e) => {
    cached = undefined;
    throw e;
  }));
  const v = JSON.parse(
    mod.verify_bundle_json(b.report, JSON.stringify({ files: b.files }), "verify"),
  );
  if (!v.summary || !Array.isArray(v.claims) || v.claims.length === 0)
    throw Error(
      "No checkable Paperproof claims. Use a report containing [evidence: …] and its text files.",
    );
  return {
    version: mod.version(),
    exit: Number(v.exit_code),
    claims: v.claims as { line: number; status: string; detail: string }[],
    summary: v.summary as Record<string, number>,
    statement: String(v.statement_json),
  };
}
