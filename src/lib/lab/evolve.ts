import { bindRows } from "./normalize";
import { buildDocument } from "./sandbox";
import {
  PATTERN_LABEL,
  VARIANT_LETTERS,
  emptyMeasure,
  tally,
  uid,
  type Project,
  type ReleaseInfo,
  type Revision,
  type Spec,
  type TestResult,
} from "./types";
import { fmtMs, median } from "./url";

export type SpecDiff = { added: string[]; removed: string[]; changed: string[] };

function setDiff<T>(
  before: T[],
  after: T[],
  id: (x: T) => string,
  name: (x: T) => string,
  what: string,
  out: SpecDiff,
  same?: (a: T, b: T) => string | null,
) {
  const b = new Map(before.map((x) => [id(x), x]));
  const a = new Map(after.map((x) => [id(x), x]));
  for (const [k, x] of a) {
    const old = b.get(k);
    if (!old) out.added.push(`${what} ${name(x)}`);
    else {
      const note = same?.(old, x);
      if (note) out.changed.push(`${what} ${name(x)}: ${note}`);
    }
  }
  for (const [k, x] of b) if (!a.has(k)) out.removed.push(`${what} ${name(x)}`);
}

/** The real differences in fields and controls between a parent interface and its child. */
export function diffSpec(parent: Spec, child: Spec): SpecDiff {
  const d: SpecDiff = { added: [], removed: [], changed: [] };
  if (parent.pattern !== child.pattern)
    d.changed.push(`pattern: ${PATTERN_LABEL[parent.pattern]} to ${PATTERN_LABEL[child.pattern]}`);
  setDiff(
    parent.fields,
    child.fields,
    (f) => f.key,
    (f) => f.label || f.key,
    "field",
    d,
    (o, n) => {
      const notes: string[] = [];
      if (o.type !== n.type) notes.push(`type ${o.type} to ${n.type}`);
      if (o.options.join("|") !== n.options.join("|"))
        notes.push(`choices ${o.options.length} to ${n.options.length}`);
      return notes.join(", ") || null;
    },
  );
  setDiff(
    parent.inputs,
    child.inputs,
    (i) => i.key,
    (i) => i.label || i.key,
    "input",
    d,
    (o, n) => (o.type !== n.type ? `type ${o.type} to ${n.type}` : null),
  );
  setDiff(
    parent.outputs,
    child.outputs,
    (o) => o.label,
    (o) => o.label,
    "result",
    d,
    (o, n) => (o.expr !== n.expr ? `formula ${o.expr} to ${n.expr}` : null),
  );
  setDiff(
    parent.criteria,
    child.criteria,
    (c) => c.label,
    (c) => c.label,
    "criterion",
    d,
    (o, n) => (o.weight !== n.weight ? `weight ${o.weight} to ${n.weight}` : null),
  );
  setDiff(
    parent.facets,
    child.facets,
    (f) => f,
    (f) => f,
    "filter",
    d,
  );
  if (parent.groupBy !== child.groupBy && (parent.groupBy || child.groupBy))
    d.changed.push(`grouping: ${parent.groupBy || "none"} to ${child.groupBy || "none"}`);
  if (parent.titleField !== child.titleField && (parent.titleField || child.titleField))
    d.changed.push(`title field: ${parent.titleField || "none"} to ${child.titleField || "none"}`);
  if (parent.template !== child.template && (parent.template || child.template))
    d.changed.push("form text rewritten");
  return d;
}

/** Controls a design owns beyond the shared data columns. Used to see what a merge really kept. */
function controls(s: Spec, withFields: boolean): string[] {
  return [
    `pattern:${s.pattern}`,
    ...s.inputs.map((i) => `input:${i.key}`),
    ...s.outputs.map((o) => `result:${o.label}`),
    ...s.criteria.map((c) => `criterion:${c.label}`),
    ...s.facets.map((f) => `filter:${f}`),
    ...(s.groupBy ? [`group:${s.groupBy}`] : []),
    ...(withFields ? s.fields.map((f) => `field:${f.key}`) : []),
  ];
}

/**
 * A structure check on a merged interface: which controls of each parent it still has. A parent
 * that left nothing behind is reported, so an unsatisfied merge is never shown as done.
 */
export function mergeCheck(
  merged: Spec,
  parents: [Spec, Spec],
  letters: [string, string],
): { kept: string[][]; unmet: string[] } {
  const withFields = merged.rowSource !== "dataset";
  const have = new Set(controls(merged, withFields));
  const kept = parents.map((p) => controls(p, withFields).filter((c) => have.has(c)));
  const unmet: string[] = [];
  kept.forEach((k, i) => {
    if (!k.length)
      unmet.push(
        `Structure check: nothing particular to ${letters[i]} (its pattern, inputs, results, criteria, filters or grouping) is in the merged version.`,
      );
  });
  return { kept, unmet };
}

const failing = (tests: TestResult[] | undefined) =>
  (tests ?? []).filter((t) => (t.status ?? (t.pass ? "pass" : "fail")) === "fail");
const skipped = (tests: TestResult[] | undefined) =>
  (tests ?? []).filter((t) => t.status === "skip");

export type Recorded = {
  lines: string[];
  failures: number;
  ratings: number;
  trials: number;
  skipped: number;
  has: boolean;
};

/**
 * Collects what was really recorded for one revision: failed self checks, the person's scores and
 * timed attempts. Skipped checks are listed apart and never counted as failures or passes.
 */
export function gatherEvidence(p: Project, revisionId: string, winner?: number): Recorded {
  const rev = p.revisions.find((r) => r.id === revisionId);
  const out: Recorded = { lines: [], failures: 0, ratings: 0, trials: 0, skipped: 0, has: false };
  if (!rev) return out;
  rev.specs.forEach((_, i) => {
    const m = p.measures[`${rev.id}:${i}`] ?? emptyMeasure();
    const who = `${VARIANT_LETTERS[i]}${winner === i ? " (winner)" : ""}`;
    for (const t of failing(m.tests)) {
      out.failures++;
      out.lines.push(`${who} failed check "${t.name}": ${t.detail}`.slice(0, 400));
    }
    const sk = skipped(m.tests);
    if (sk.length) {
      out.skipped += sk.length;
      out.lines.push(
        `${who} had ${sk.length} checks that could not run (not counted): ${sk.map((t) => t.name).join("; ")}`.slice(
          0,
          400,
        ),
      );
    }
    const scores = p.criteria
      .filter((c) => m.scores[c] != null)
      .map((c) => `${c} ${m.scores[c]}/5`);
    if (scores.length) {
      out.ratings += scores.length;
      out.lines.push(`${who} scored by the person: ${scores.join(", ")}`.slice(0, 400));
    }
    if (m.trials.length) {
      out.trials += m.trials.length;
      const done = m.trials.filter((t) => t.completed);
      const med = median(done.map((t) => t.ms));
      out.lines.push(
        `${who} timed attempts: ${done.length} of ${m.trials.length} completed${med != null ? `, median ${fmtMs(med)}` : ""}`,
      );
    }
  });
  out.lines = out.lines.slice(0, 24);
  out.has = out.failures + out.ratings + out.trials > 0;
  return out;
}

/** State of the checks on a revision's three children: used to decide whether a repair may run. */
export function childChecks(p: Project, rev: Revision): { reported: boolean; failures: string[] } {
  const all = rev.specs.map((_, i) => p.measures[`${rev.id}:${i}`]?.tests);
  const reported = all.every((t) => Array.isArray(t));
  const failures = all.flatMap((t, i) =>
    failing(t).map((f) =>
      `${VARIANT_LETTERS[i]} failed check "${f.name}": ${f.detail}`.slice(0, 400),
    ),
  );
  return { reported, failures: failures.slice(0, 24) };
}

export function checkLine(tests: TestResult[] | undefined): string {
  if (!tests) return "checks not reported";
  const s = tally(tests);
  return `${s.passed} of ${s.ran} checks passed${s.skipped ? `, ${s.skipped} skipped` : ""}`;
}

export type ReleaseOptions = { author: string; licence: string; includeData: boolean };

/** What a release would carry, shown to the person before they decide. */
export function releasePreview(p: Project, revisionId: string, variant: number) {
  const rev = p.revisions.find((r) => r.id === revisionId);
  const spec = rev?.specs[variant];
  const fileRows = spec?.rowSource === "dataset" ? (p.dataset?.rows.length ?? 0) : 0;
  return {
    title: spec?.title ?? "",
    fileRows,
    fileName: fileRows ? (p.dataset?.name ?? "") : "",
    columns: fileRows ? (p.dataset?.columns.length ?? 0) : 0,
    sourceRows: spec?.rowSource === "source" ? spec.rows.length : 0,
    edits: p.states[`${revisionId}:${variant}`] !== undefined,
    choiceLists:
      (spec?.fields ?? []).filter((f) => f.options.length).length +
      (spec?.inputs ?? []).filter((i) => i.options.length).length,
  };
}

/**
 * Builds a release of the approved winner only: one interface, no task, memory, log, scores,
 * source or other versions. Data and edits are left out unless the person chose to include them.
 */
export function buildRelease(
  p: Project,
  opts: ReleaseOptions,
): { record: Project; html: string; fileSpec: Spec } {
  const w = p.winner;
  const rev = w ? p.revisions.find((r) => r.id === w.revisionId) : undefined;
  const stored = w ? rev?.specs[w.variant] : undefined;
  if (!w || !rev || !stored) throw new Error("Select a winner before releasing.");
  const author = opts.author.trim().slice(0, 120);
  if (!author) throw new Error("Add an author credit for the release.");
  const at = new Date().toISOString();
  const version = (p.releases ?? 0) + 1;
  const keepData = opts.includeData;
  const spec: Spec = keepData
    ? structuredClone(stored)
    : { ...structuredClone(stored), rows: [], rowSource: "empty" };
  const withFile = keepData && spec.rowSource === "dataset" && p.dataset;
  const state = keepData ? p.states[`${rev.id}:${w.variant}`] : undefined;
  const info: ReleaseInfo = {
    of: p.id,
    version,
    at,
    author,
    licence: opts.licence.trim().slice(0, 2000),
    includesData: keepData,
  };
  const rid = uid();
  const record: Project = {
    id: uid(),
    name: `${spec.title} · release v${version}`.slice(0, 200),
    task: "",
    createdAt: at,
    updatedAt: at,
    paused: false,
    memory: [],
    revisions: [
      {
        id: rid,
        at,
        kind: rev.kind,
        engine: rev.engine,
        ms: rev.ms,
        specs: [spec],
        notes: [],
        ...(rev.model ? { model: rev.model } : {}),
      },
    ],
    currentRevision: rid,
    winner: { revisionId: rid, variant: 0, at: w.at },
    events: [{ at, label: `Released as v${version} by ${author}`.slice(0, 300) }],
    measures: {},
    states: state !== undefined ? { [`${rid}:0`]: structuredClone(state) } : {},
    criteria: [],
    release: info,
    ...(withFile ? { dataset: structuredClone(withFile) } : {}),
  };
  const fileSpec = bindRows(spec, record.dataset);
  return {
    record,
    fileSpec,
    html: buildDocument(fileSpec, state, {
      version,
      author,
      licence: info.licence,
      at,
      includesData: keepData,
    }),
  };
}

export function releaseHtml(record: Project): string {
  const r = record.release;
  const rev = record.revisions[0];
  const spec = rev?.specs[0];
  if (!r || !rev || !spec) throw new Error("This release is damaged.");
  return buildDocument(bindRows(spec, record.dataset), record.states[`${rev.id}:0`], {
    version: r.version,
    author: r.author,
    licence: r.licence,
    at: r.at,
    includesData: r.includesData,
  });
}
