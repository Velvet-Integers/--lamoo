import { z } from "zod";
import { buildLocalSpecs } from "../local-engine";
import { normalizeSpec, bindRows } from "../normalize";
import { datasetFromCsv } from "../csv";
import { LIMITS, type Project, SpecSchema, TrialSchema, uid } from "../types";
import { estimateSaving, summarize } from "../stats";
import { buildRelease } from "../evolve";
import { bundleSchema, decodeRun, signature } from "../experiments";
import { parseReceipt, bindReceipt } from "../native";
import { readPort } from "../../sol2lean/port";
import captures from "../../../../public/experiments/latest.json?raw";
import reference from "../../../../public/sol2lean/native.json?raw";
import { Failure, digest } from "./guard.server";

export function generate(raw: unknown) {
  const { task, csv } = z
    .object({
      task: z.string().trim().min(1).max(LIMITS.task),
      csv: z.string().min(1).max(LIMITS.fileBytes).optional(),
      mode: z.literal("local").optional(),
    })
    .strict()
    .parse(raw);
  const dataset = csv ? datasetFromCsv("API upload", csv) : undefined;
  const specs = buildLocalSpecs(task, dataset).map((s) =>
    SpecSchema.parse(bindRows(normalizeSpec(s, { dataset }).spec, dataset)),
  );
  return { engine: "local", specs, truncation: dataset?.truncation };
}
export function benchmark(raw: unknown) {
  const b = z
    .object({
      trials: z
        .array(
          TrialSchema.refine(
            (t) =>
              t.correct <= t.total &&
              t.variant.trim() !== "" &&
              Number.isSafeInteger(t.total) &&
              Number.isSafeInteger(t.correct),
          ),
        )
        .min(1)
        .max(5000),
      baseline: z.string().optional(),
      runsPerMonth: z.number().int().positive().optional(),
      hourlyCost: z.number().positive().optional(),
    })
    .parse(raw);
  const names = [...new Set(b.trials.map((t) => t.variant))];
  if (
    names.length > 100 ||
    (b.baseline && !names.includes(b.baseline)) ||
    new Set(b.trials.map((t) => t.id)).size !== b.trials.length
  )
    throw new Failure("Check baseline and trial IDs. Compare at most 100 variants.");
  const baseline = b.baseline ? summarize(b.baseline, b.trials).medianSeconds : undefined;
  return {
    variants: names.map((name) => {
      const stats = summarize(name, b.trials);
      return {
        ...stats,
        saving: estimateSaving(
          baseline,
          stats.medianSeconds,
          b.runsPerMonth ?? 0,
          b.hourlyCost ?? 0,
        ),
      };
    }),
  };
}
export function release(raw: unknown) {
  const d = z
    .object({
      spec: SpecSchema,
      author: z.string().trim().min(1).max(120),
      licence: z.string().max(2000).default(""),
      includeData: z.boolean().default(false),
    })
    .parse(raw);
  const at = new Date().toISOString(),
    id = uid();
  const project: Project = {
    name: d.spec.title,
    task: "",
    createdAt: at,
    updatedAt: at,
    id: uid(),
    paused: false,
    memory: [],
    criteria: [],
    revisions: [{ id, at, kind: "import", engine: "local", specs: [d.spec], ms: 0, notes: [] }],
    winner: { revisionId: id, at, variant: 0 },
    events: [],
    states: {},
    measures: {},
  };
  const { html, record } = buildRelease(project, d);
  return { html, release: record.release };
}
const files = z
  .record(z.string().regex(/^[A-Za-z0-9][\w.-]{0,119}$/), z.string())
  .refine((f) => Object.keys(f).length > 0 && Object.keys(f).length <= 100);
export async function evidence(raw: unknown) {
  const b = z.object({ files }).parse(raw);
  const report = (
    await Promise.all(
      Object.keys(b.files)
        .sort()
        .map(
          async (k) =>
            "- CLAIM: " +
            k +
            " matches the captured bytes [evidence: sha256 " +
            k +
            " == " +
            (await digest(b.files[k]!)) +
            "]",
        ),
    )
  ).join("\n");
  return { ...b, report };
}
async function verifyBundle(raw: unknown) {
  const b = bundleSchema.parse(raw);
  const expected = await evidence(b);
  const actual = b.report.trim().split(/\r?\n/).sort(),
    required = expected.report.split("\n").sort();
  const valid = actual.length === required.length && actual.every((s, i) => s === required[i]);
  return {
    valid,
    checked: required.length,
    missingOrChanged: required.filter((s) => !actual.includes(s)),
    unexpected: actual.filter((s) => !required.includes(s)),
  };
}
export async function verify(raw: unknown) {
  if (raw && typeof raw === "object" && "receipt" in raw) {
    const d = z
      .object({
        receipt: z.unknown(),
        module: z.string(),
        program: z.string().min(32).max(44),
        files: z.record(z.string(), z.string()),
      })
      .parse(raw);
    try {
      return {
        scope: "receipt binding",
        receipt: await bindReceipt(d.receipt, d.program, readPort(d.module, d.files)),
      };
    } catch {
      throw new Failure("Inconsistent native receipt or program files.", 422);
    }
  }
  return verifyBundle(raw);
}
async function reviewed(raw: unknown) {
  const r = decodeRun(raw);
  if (!(await verifyBundle(r.bundle)).valid) throw new Failure("Evidence mismatch.", 422);
  return { history: r.history, observations: r.observations, meta: r.meta };
}
export async function results() {
  return {
    source: "published capture",
    ...(await reviewed(JSON.parse(captures))),
    native: parseReceipt(JSON.parse(reference)),
  };
}
export async function replay(raw: unknown) {
  const d = z
    .object({
      signature: z.string().regex(signature),
      bundle: bundleSchema.extend({ format: z.literal("lamoo.experiments.v1") }).optional(),
    })
    .strict()
    .parse(raw);
  const r = await reviewed(d.bundle ?? JSON.parse(captures));
  if (r.history.signature !== d.signature)
    throw new Failure("No matching receipt. Dispatch a replay or supply a matching bundle.", 404);
  return {
    source: d.bundle ? "submitted capture" : "published capture",
    history: r.history,
    meta: r.meta,
  };
}
