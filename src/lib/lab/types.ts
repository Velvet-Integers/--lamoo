import { z } from "zod";

/** Limits enforced on every input, client and server. */
export const LIMITS = {
  task: 2000,
  instruction: 800,
  paste: 60_000,
  datasetRows: 500,
  datasetCols: 30,
  cell: 400,
  fileBytes: 1_500_000,
  fetchBytes: 1_500_000,
  evidenceText: 14_000,
  evidenceLinks: 80,
  evidenceHeadings: 60,
  memory: 12,
  /** A spec holds every accepted dataset row and column, so these match the dataset limits. */
  specRows: 500,
  specFields: 30,
  key: 60,
  label: 80,
  option: 60,
  options: 12,
  revisions: 12,
} as const;

export const PATTERNS = [
  "table",
  "board",
  "finder",
  "checklist",
  "calculator",
  "matrix",
  "form",
] as const;
export type Pattern = (typeof PATTERNS)[number];

export const PATTERN_LABEL: Record<Pattern, string> = {
  table: "Sortable table",
  board: "Status board",
  finder: "Filter and shortlist",
  checklist: "Step checklist",
  calculator: "Calculator",
  matrix: "Decision matrix",
  form: "Guided form",
};

const short = (n: number) => z.string().max(n);

export const FieldSchema = z.object({
  key: short(LIMITS.key),
  label: short(LIMITS.label),
  type: z.enum(["text", "number", "date", "bool", "url", "choice"]),
  options: z.array(short(LIMITS.option)).max(LIMITS.options),
});
export type Field = z.infer<typeof FieldSchema>;

export const SpecSchema = z.object({
  title: short(90),
  approach: short(320),
  pattern: z.enum(PATTERNS),
  rowSource: z.enum(["dataset", "source", "empty"]),
  fields: z.array(FieldSchema).max(LIMITS.specFields),
  rows: z.array(z.array(short(LIMITS.cell)).max(LIMITS.specFields)).max(LIMITS.specRows),
  titleField: short(60),
  groupBy: short(60),
  facets: z.array(short(60)).max(4),
  inputs: z
    .array(
      z.object({
        key: short(40),
        label: short(80),
        type: z.enum(["number", "text", "longtext", "choice"]),
        options: z.array(short(60)).max(12),
        unit: short(16),
      }),
    )
    .max(10),
  outputs: z.array(z.object({ label: short(80), expr: short(240), unit: short(16) })).max(8),
  criteria: z.array(z.object({ label: short(60), weight: z.number().min(0).max(5) })).max(8),
  template: short(1200),
});
export type Spec = z.infer<typeof SpecSchema>;

/** What was cut when a file went over the limits. Zero means nothing was cut. */
export type Truncation = { rows: number; columns: number; cells: number; headers: number };

export type Dataset = {
  name: string;
  /** Unique keys, at most LIMITS.key characters each. */
  columns: string[];
  /** The header as the person wrote it, at most LIMITS.label characters. Same order as columns. */
  labels?: string[];
  rows: string[][];
  totalRows: number;
  truncated: boolean;
  truncation?: Truncation;
};

export function truncationNote(d: Dataset): string {
  const t = d.truncation;
  if (!t)
    return d.truncated
      ? `cut at the limit of ${LIMITS.datasetRows} rows and ${LIMITS.datasetCols} columns`
      : "";
  const parts: string[] = [];
  if (t.rows) parts.push(`${t.rows} rows over the ${LIMITS.datasetRows} row limit were left out`);
  if (t.columns)
    parts.push(`${t.columns} columns over the ${LIMITS.datasetCols} column limit were left out`);
  if (t.cells)
    parts.push(
      `${t.cells} long ${t.cells === 1 ? "cell was" : "cells were"} cut at ${LIMITS.cell} characters`,
    );
  if (t.headers)
    parts.push(`${t.headers} long column ${t.headers === 1 ? "name was" : "names were"} shortened`);
  return parts.join("; ");
}

const DatasetSchema = z.object({
  name: z.string().max(400),
  columns: z.array(short(LIMITS.cell)).min(1).max(LIMITS.datasetCols),
  labels: z.array(short(LIMITS.cell)).max(LIMITS.datasetCols).optional(),
  rows: z.array(z.array(short(LIMITS.cell)).max(LIMITS.datasetCols)).max(LIMITS.datasetRows),
  totalRows: z.number().int().min(0),
  truncated: z.boolean(),
  truncation: z
    .object({ rows: z.number(), columns: z.number(), cells: z.number(), headers: z.number() })
    .optional(),
});

export type Evidence = {
  kind: "url" | "paste" | "file";
  url?: string;
  finalUrl?: string;
  fetchedAt: string;
  scope: string;
  title: string;
  description: string;
  headings: string[];
  links: { text: string; href: string }[];
  text: string;
  bytes: number;
  truncated: boolean;
};

/** status "skip" means the check could not run; it is never counted as passed or in a total. */
export type TestResult = {
  name: string;
  pass: boolean;
  status?: "pass" | "fail" | "skip";
  detail: string;
};

export function tally(tests: TestResult[] | undefined): {
  passed: number;
  failed: number;
  skipped: number;
  ran: number;
} {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const t of tests ?? []) {
    const s = t.status ?? (t.pass ? "pass" : "fail");
    if (s === "skip") skipped++;
    else if (s === "pass" && t.pass) passed++;
    else failed++;
  }
  return { passed, failed, skipped, ran: passed + failed };
}

export type Measure = {
  tests?: TestResult[];
  renderMs?: number;
  interactions: number;
  activeMs: number;
  trials: { at: string; ms: number; completed: boolean }[];
  scores: Record<string, number>;
};

export type Revision = {
  id: string;
  at: string;
  kind:
    "generate" | "retry" | "follow-up" | "local" | "import" | "combine" | "challenge" | "repair";
  instruction?: string;
  engine: "ai" | "local";
  model?: string;
  providers?: string[];
  ms: number;
  specs: Spec[];
  notes: string[];
  /** Where a forked revision came from, so its history can be traced. */
  lineage?: { project: string; revision: string; variant: number; version: number };
  /** The interfaces this revision was made from: combine has two, evolve and challenge one, repair three. */
  parents?: Parent[];
  /** For a combine: what the two people-written "keep" notes asked for. */
  keep?: string[];
  /** For a combine: what could not be kept, as reported by the AI service and by the structure check. */
  unmet?: string[];
  /** Measured facts from this browser that were sent with a challenge or repair. */
  evidence?: string[];
};

export type Parent = { revision: string; version: number; variant: number };

/** One AI generation request. The budget counts these, nothing else. */
export type Budget = {
  cap: number;
  used: number;
  since?: string;
  log: { at: string; kind: string }[];
};
export const DEFAULT_CAP = 5;
export const MAX_CAP = 200;

/** A legacy agent has no budget yet: it starts at zero used, counted from its first request on. */
export function budgetOf(p: { budget?: Budget | undefined }): Budget & { left: number } {
  const b = p.budget ?? { cap: DEFAULT_CAP, used: 0, log: [] };
  return { ...b, left: Math.max(0, b.cap - b.used) };
}

/** Marks a project as the released copy of one approved winner. It holds nothing else of the agent. */
/** It names the source agent only by id: the agent's name can repeat the private task. */
export type ReleaseInfo = {
  of: string;
  version: number;
  at: string;
  author: string;
  licence: string;
  includesData: boolean;
};

export type LabEvent = { at: string; label: string; ms?: number; detail?: string; error?: boolean };

export type Project = {
  id: string;
  name: string;
  task: string;
  createdAt: string;
  updatedAt: string;
  paused: boolean;
  pendingUrl?: string;
  source?: Evidence;
  dataset?: Dataset;
  memory: string[];
  revisions: Revision[];
  currentRevision?: string;
  /** Which interface (0 to 2) opens first, used when a fork was made from one of them. */
  focus?: number;
  winner?: { revisionId: string; variant: number; at: string };
  events: LabEvent[];
  measures: Record<string, Measure>;
  states: Record<string, unknown>;
  criteria: string[];
  forkOf?: string;
  shareToken?: string;
  budget?: Budget;
  /** How many releases were made from this agent. The next one is this plus one. */
  releases?: number;
  release?: ReleaseInfo;
};

export type Trial = {
  id: string;
  at: string;
  variant: string;
  tester: string;
  completed: boolean;
  correct: number;
  total: number;
  seconds: number;
  timing: "stopwatch" | "manual";
  note: string;
};

export type Review = {
  id: string;
  at: string;
  variant: string;
  decision: "approved" | "changes" | "rejected";
  reviewer: string;
  note: string;
};

export type Experiment = {
  id: string;
  name: string;
  process: string;
  baselineSteps: string;
  createdAt: string;
  updatedAt: string;
  dataset?: Dataset;
  alternatives?: {
    at: string;
    engine: "ai" | "local";
    model?: string;
    ms: number;
    specs: Spec[];
    notes: string[];
  };
  states: Record<string, unknown>;
  trials: Trial[];
  reviews: Review[];
  assumptions: { runsPerMonth: string; hourlyCost: string; currency: string };
  inviteToken?: string;
};

export const VARIANT_LETTERS = ["A", "B", "C"] as const;

export function uid(): string {
  return crypto.randomUUID();
}

export function token(): string {
  const b = new Uint8Array(20);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function emptyMeasure(): Measure {
  return { interactions: 0, activeMs: 0, trials: [], scores: {} };
}

export const DEFAULT_CRITERIA = ["Clear at first glance", "Fewer steps", "Fits my task"];

/** Cuts a model answer down to the validator's capacity before it is checked, instead of rejecting it. */
export function clampSpec(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : v);
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n) : v);
  const each = (v: unknown, n: number, fn: (x: Record<string, unknown>) => unknown) => {
    const l = list(v, n);
    return Array.isArray(l)
      ? l.map((x) => (x && typeof x === "object" ? fn(x as Record<string, unknown>) : x))
      : l;
  };
  const opts = (v: unknown) => {
    const l = list(v, LIMITS.options);
    return Array.isArray(l) ? l.map((o) => str(o, LIMITS.option)) : l;
  };
  return {
    ...r,
    title: str(r["title"], 90),
    approach: str(r["approach"], 320),
    fields: each(r["fields"], LIMITS.specFields, (f) => ({
      ...f,
      key: str(f["key"], LIMITS.key),
      label: str(f["label"], LIMITS.label),
      options: opts(f["options"]),
    })),
    rows: Array.isArray(r["rows"])
      ? r["rows"]
          .slice(0, LIMITS.specRows)
          .map((row) =>
            Array.isArray(row)
              ? row.slice(0, LIMITS.specFields).map((c) => str(c, LIMITS.cell))
              : row,
          )
      : r["rows"],
    titleField: str(r["titleField"], LIMITS.key),
    groupBy: str(r["groupBy"], LIMITS.key),
    facets: Array.isArray(r["facets"])
      ? r["facets"].slice(0, 4).map((f) => str(f, LIMITS.key))
      : r["facets"],
    inputs: each(r["inputs"], 10, (i) => ({
      ...i,
      key: str(i["key"], 40),
      label: str(i["label"], LIMITS.label),
      options: opts(i["options"]),
      unit: str(i["unit"], 16),
    })),
    outputs: each(r["outputs"], 8, (o) => ({
      ...o,
      label: str(o["label"], LIMITS.label),
      expr: str(o["expr"], 240),
      unit: str(o["unit"], 16),
    })),
    criteria: each(r["criteria"], 8, (c) => ({
      ...c,
      label: str(c["label"], 60),
      weight: typeof c["weight"] === "number" ? Math.min(5, Math.max(0, c["weight"])) : c["weight"],
    })),
    template: str(r["template"], 1200),
  };
}

const EvidenceSchema = z.object({
  kind: z.enum(["url", "paste", "file"]),
  url: z.string().max(2100).optional(),
  finalUrl: z.string().max(2100).optional(),
  fetchedAt: z.string().max(40),
  scope: z.string().max(600),
  title: z.string().max(400),
  description: z.string().max(800),
  headings: z.array(z.string().max(400)).max(LIMITS.evidenceHeadings),
  links: z
    .array(z.object({ text: z.string().max(400), href: z.string().max(2100) }))
    .max(LIMITS.evidenceLinks),
  text: z.string().max(LIMITS.evidenceText),
  bytes: z.number(),
  truncated: z.boolean(),
});
const when = z.string().max(40);
const RevisionSchema = z.object({
  id: z.string().min(1).max(80),
  at: when,
  kind: z.enum([
    "generate",
    "retry",
    "follow-up",
    "local",
    "import",
    "combine",
    "challenge",
    "repair",
  ]),
  instruction: z.string().max(LIMITS.instruction).optional(),
  engine: z.enum(["ai", "local"]),
  model: z.string().max(120).optional(),
  providers: z.array(z.string().max(160)).length(3).optional(),
  ms: z.number(),
  specs: z.array(SpecSchema).min(1).max(3),
  notes: z.array(z.string().max(600)).max(60),
  lineage: z
    .object({
      project: z.string().max(80),
      revision: z.string().max(80),
      variant: z.number().int().min(0).max(2),
      version: z.number().int().min(1),
    })
    .optional(),
  parents: z
    .array(
      z.object({
        revision: z.string().max(80),
        version: z.number().int().min(1),
        variant: z.number().int().min(0).max(2),
      }),
    )
    .max(3)
    .optional(),
  keep: z.array(z.string().max(LIMITS.instruction)).max(2).optional(),
  unmet: z.array(z.string().max(600)).max(6).optional(),
  evidence: z.array(z.string().max(400)).max(30).optional(),
});
const EventSchema = z.object({
  at: when,
  label: z.string().max(300),
  ms: z.number().optional(),
  detail: z.string().max(1200).optional(),
  error: z.boolean().optional(),
});

const MeasureSchema = z.object({
  tests: z
    .array(
      z.object({
        name: z.string().max(200),
        pass: z.boolean(),
        status: z.enum(["pass", "fail", "skip"]).optional(),
        detail: z.string().max(600),
      }),
    )
    .max(40)
    .optional(),
  renderMs: z.number().optional(),
  interactions: z.number(),
  activeMs: z.number(),
  trials: z.array(z.object({ at: when, ms: z.number(), completed: z.boolean() })).max(500),
  scores: z.record(z.string(), z.number()),
});

/** Shape checks for imported backups. Anything that does not match is rejected, never repaired. */
export const ProjectSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().max(200),
  task: z.string().max(LIMITS.task),
  createdAt: when,
  updatedAt: when,
  paused: z.boolean(),
  pendingUrl: z.string().max(2100).optional(),
  source: EvidenceSchema.optional(),
  dataset: DatasetSchema.optional(),
  memory: z.array(z.string().max(LIMITS.instruction)).max(LIMITS.memory),
  revisions: z.array(RevisionSchema).max(40),
  currentRevision: z.string().max(80).optional(),
  focus: z.number().int().min(0).max(2).optional(),
  winner: z
    .object({ revisionId: z.string().max(80), variant: z.number().int().min(0).max(2), at: when })
    .optional(),
  events: z.array(EventSchema).max(400),
  measures: z.record(z.string(), MeasureSchema),
  states: z.record(z.string(), z.unknown()),
  criteria: z.array(z.string().max(120)).max(12),
  forkOf: z.string().max(80).optional(),
  budget: z
    .object({
      cap: z.number().int().min(0).max(MAX_CAP),
      used: z.number().int().min(0),
      since: when.optional(),
      log: z.array(z.object({ at: when, kind: z.string().max(40) })).max(100),
    })
    .optional(),
  releases: z.number().int().min(0).optional(),
  release: z
    .object({
      of: z.string().max(80),
      version: z.number().int().min(1),
      at: when,
      author: z.string().max(120),
      licence: z.string().max(2000),
      includesData: z.boolean(),
    })
    .optional(),
});

export const TrialSchema = z.object({
  id: z.string().max(80),
  at: when,
  variant: z.string().max(40),
  tester: z.string().max(120),
  completed: z.boolean(),
  correct: z.number().min(0),
  total: z.number().min(0),
  seconds: z.number().min(0),
  timing: z.enum(["stopwatch", "manual"]),
  note: z.string().max(1000),
});
export const ReviewSchema = z.object({
  id: z.string().max(80),
  at: when,
  variant: z.string().max(40),
  decision: z.enum(["approved", "changes", "rejected"]),
  reviewer: z.string().max(120),
  note: z.string().max(1000),
});
export const ExperimentSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().max(200),
  process: z.string().max(2000),
  baselineSteps: z.string().max(4000),
  createdAt: when,
  updatedAt: when,
  dataset: DatasetSchema.optional(),
  alternatives: z
    .object({
      at: when,
      engine: z.enum(["ai", "local"]),
      model: z.string().max(120).optional(),
      ms: z.number(),
      specs: z.array(SpecSchema).min(1).max(3),
      notes: z.array(z.string().max(600)).max(60),
    })
    .optional(),
  states: z.record(z.string(), z.unknown()),
  trials: z.array(TrialSchema).max(2000),
  reviews: z.array(ReviewSchema).max(500),
  assumptions: z.object({
    runsPerMonth: z.string().max(40),
    hourlyCost: z.string().max(40),
    currency: z.string().max(12),
  }),
});
