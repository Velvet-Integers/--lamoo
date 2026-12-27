import { z } from "zod";
import { LIMITS, type Dataset } from "@/lib/lab/types";

export const revision = "a8edd3a64bc4b73963ef1c869d50863b67b4dc82";
export const sourceUrl = "https://github.com/Circular-fi/sol2lean/tree/" + revision;
export const modulePattern = /^[A-Z][A-Za-z0-9]{0,47}$/;
export const filenames = [
  "Handlers.lean",
  "Holes.lean",
  "Validate.lean",
  "Types.lean",
  "Proofs.lean",
  "Skeleton.lean",
  "Program.lean",
  "Idl.lean",
  "Report.json",
] as const;
const text = z.string();
const count = z.number().int().nonnegative();
const shape = z.object({
  name: text.min(1).max(150),
  anchor: text.min(1).max(50),
  program_id: text.regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  instructions: z
    .array(z.object({ name: text.min(1), accounts: text.min(1), args: z.array(z.unknown()) }))
    .min(1),
  accounts: z.record(z.string(), z.object({ fields: z.array(z.unknown()) })),
  types: z.array(z.unknown()),
});
export type AnchorModel = z.infer<typeof shape>;
export function readModel(raw: string) {
  if (new TextEncoder().encode(raw).length > LIMITS.fileBytes)
    throw Error("Choose a model under 1.5 MB.");
  const result = shape.safeParse(JSON.parse(raw));
  if (!result.success)
    throw Error(
      "Choose model.json from s2l-model with a literal program ID. Raw Rust, IDLs and replay reports use different formats.",
    );
  const model = result.data;
  if (model.instructions.some((i) => !Object.hasOwn(model.accounts, i.accounts)))
    throw Error("An instruction is missing its account context.");
  return model;
}

export function suggestModule(name: string) {
  const cleaned = name
    .split(/[^a-zA-Z0-9]+/)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join("")
    .slice(0, 48);
  return modulePattern.test(cleaned) ? cleaned : "AnchorPort";
}
const reportSchema = z
  .object({
    profile: text,
    checks: z.array(
      z.object({ id: text, instruction: text, account: text, constraint: text, error: text }),
    ),
    holes: z.array(
      z.object({ name: text, instruction: text, account: text, expr: text, why: text }),
    ),
    proofs: z.object({
      fields: count,
      fields_with_theorem: count,
      not_covered: z.array(z.object({ function: text, first_statement: text })),
    }),
  })
  .refine((r) => r.proofs.fields_with_theorem <= r.proofs.fields);
const generated = z.partialRecord(z.enum(filenames), text);
export type Port = ReturnType<typeof readPort>;

export function readPort(name: string, data: unknown) {
  if (!modulePattern.test(name))
    throw Error("Use an uppercase letter first and at most 48 letters or digits.");
  const parsed = generated.safeParse(data);
  if (!parsed.success) throw Error("Unexpected generator output.");
  const files = parsed.data;
  if (filenames.some((f) => f !== "Idl.lean" && !files[f]))
    throw Error("The generator produced an incomplete port.");
  const report = reportSchema.safeParse(JSON.parse(files["Report.json"]!));
  if (!report.success) throw Error("The generator report is inconsistent.");
  const handlers = Array.from(
    files["Handlers.lean"]!.matchAll(/^@\[noinline\] def (handle\w+)\b/gm),
    (m) => m[1]!,
  );
  return { name, files, report: report.data, handlers };
}

export function reviewDataset(p: Port): Dataset {
  const rows = [
    ...p.handlers.map((h) => [
      h,
      "Implement",
      "Handler",
      "Write the instruction body in Handlers.lean",
    ]),
    ...p.report.holes.map((h) => [h.name, "Implement", h.instruction, h.why]),
    ...p.report.proofs.not_covered.map((f) => [
      f.function,
      "Prove",
      "Field constraint",
      "No theorem generated for this function",
    ]),
    ...p.report.checks.map((c) => [c.id, "Review", c.instruction, c.error]),
  ];
  if (!rows.length) throw Error("There are no items to review.");
  if (
    rows.length > LIMITS.datasetRows ||
    rows.some((row) => row.some((value) => value.length > LIMITS.cell))
  )
    throw Error(
      "This review exceeds the lab’s row or cell limit. Download the complete ZIP instead.",
    );
  return {
    name: p.name + " review",
    columns: ["Item", "Stage", "Target", "Detail"],
    rows,
    totalRows: rows.length,
    truncated: false,
  };
}

const replaySchema = z
  .object({
    program: text,
    elf_a: text.min(1),
    elf_b: text.min(1),
    transactions: count.positive(),
    ab_match: count,
    ab_known_gap: count,
    fidelity: count,
    lamports: count,
    token_programs: z.enum(["real", "stub"]),
    token_checked: count,
    token_balances: count,
    skipped_missing: count,
    skipped_deployment: count,
    earlier: count,
    skeleton_paths: z.record(text, count),
    stubs: z.array(text),
    variants: z.record(text, z.tuple([count, count])),
    variant_divergences: z.array(z.unknown()).transform((v) => v.length),
  })
  .refine(
    (r) =>
      r.ab_match + r.ab_known_gap <= r.transactions &&
      r.fidelity <= r.transactions &&
      r.lamports <= r.transactions &&
      r.token_checked <= r.transactions &&
      r.token_balances <= r.token_checked &&
      Object.values(r.variants).every(([total, equal]) => equal <= total),
  );
export function readReplay(raw: string, program: string) {
  const res = replaySchema.safeParse(JSON.parse(raw));
  if (!res.success) throw Error("Expected a non-empty, consistent s2l-replay --json report.");
  const r = res.data;
  if (r.program !== program) throw Error("This replay refers to a different program ID.");
  const kind = Object.keys(r.skeleton_paths).length
    ? "Skeleton only"
    : r.elf_a === r.elf_b
      ? "Same ELF path"
      : "Two ELF paths";
  return { ...r, kind };
}
export type Replay = ReturnType<typeof readReplay>;
