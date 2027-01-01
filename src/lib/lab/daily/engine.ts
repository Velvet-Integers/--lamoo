import {
  CASES,
  caseById,
  fieldChoiceLabel,
  leanDiv,
  leanSub,
  type CaseDef,
  type Context,
  type Data,
  type NativeRecord,
  type OptionId,
  type Outcome,
  type Params,
} from "./cases";

/** Rotation starts here: this UTC day shows the first case in the catalogue. */
export const EPOCH = "2027-01-01";
const LAST = "2099-12-31";
const DAY = 86_400_000;
export const LETTERS: Record<OptionId, string> = { a: "A", b: "B", c: "C" };

/* ---------- dates and rotation ---------- */

/** UTC calendar day of a timestamp, as YYYY-MM-DD. */
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** A real calendar date inside the rotation range, or null. */
export function parseDay(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const ms = Date.parse(`${v}T00:00:00Z`);
  if (Number.isNaN(ms) || utcDay(ms) !== v || v < EPOCH || v > LAST) return null;
  return v;
}
export const dayIndex = (day: string) =>
  Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${EPOCH}T00:00:00Z`)) / DAY);
// Keep the published calendar separate from the catalogue. Appending a case to the
// catalogue must never silently change an old challenge link.
const ROTATION = [
  "cancellation",
  "lean-sub",
  "delegate-replace",
  "reset-window",
  "native-history",
  "lean-div",
  "delegate-allowance",
  "token-decimals",
  "agent-budget",
];
const recurring = ROTATION.filter((id) => id !== "native-history");
function schedule(day: string) {
  const i = Math.max(0, dayIndex(day));
  // The pinned replay has exactly three distinct questions. Don't invent new records.
  const afterReplay = i - ROTATION.length * 3;
  const ids = afterReplay < 0 ? ROTATION : recurring;
  const offset = afterReplay < 0 ? i : afterReplay;
  const def = caseById(ids[offset % ids.length]!) ?? CASES[0]!;
  return { def, round: Math.floor(offset / ids.length) + (afterReplay < 0 ? 0 : 3) };
}
export const caseForDay = (day: string) => schedule(day).def;

/** Generate inputs, never answers. The reviewed case engine still runs every variation. */
export function dailyInputs(day: string) {
  const { def, round: i } = schedule(day);
  if (!i) return { def, params: def.defaults };
  const step = 1 + ((i * 37) % 89);
  const mode = (...values: string[]) => values[(i - 1) % values.length]!;
  const changes = (): Params => {
    switch (def.id) {
      case "cancellation":
        return {
          mode: mode("standard", "immediate", "label"),
          cap: 2 * step + 1,
          collected: step,
          ask: step + 1 + Number(i % 5 === 0),
        };
      case "lean-sub":
        return { t: mode("int", "nat"), a: step, b: i % 3 ? step + 3 : step - 1 };
      case "delegate-replace":
        return {
          action: mode("none", "approveb", "approvea", "revoke"),
          first: step,
          second: step + 1,
          ask: step + Number(i % 3 === 0),
        };
      case "reset-window":
        return {
          policy: mode("rolling", "fixed"),
          limit: 2 * step,
          first: step + 1,
          second: step,
          gap: i % 4 === 0 ? 24 : 2,
        };
      case "native-history":
        return { metric: mode("agree", "lamports") };
      case "lean-div": {
        const divisor = i % 5 === 0 ? 0 : 2 + (i % 9);
        const number = step * 3;
        return { n: number, d: divisor, claim: leanDiv(number, divisor) + (i % 2) };
      }
      case "delegate-allowance":
        return { again: mode("yes", "no"), allowance: 2 * step, move1: step, move2: step + 1 };
      case "token-decimals":
        return { decimals: mode("0", "unknown", "2", "9", "6"), amount: i * 100 + step };
      case "agent-budget":
        return { run: mode("single", "blind", "local"), cap: step + 1, used: step };
      default:
        return {};
    }
  };
  return { def, params: { ...def.defaults, ...changes() } };
}
/** Calendar navigation is in UTC too, including month and year boundaries. */
export const shiftDay = (day: string, days: number) =>
  utcDay(Date.parse(`${day}T00:00:00Z`) + days * DAY);
export const prettyDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/* ---------- variations ---------- */

/** Checks every field against its bounds and the case's own cross-field rule. */
export function checkParams(def: CaseDef, p: Params): string | null {
  for (const f of def.fields) {
    const v = p[f.key];
    if (f.kind === "int") {
      if (typeof v !== "number" || !Number.isInteger(v) || v < f.min || v > f.max)
        return `${f.label} must be a whole number from ${f.min} to ${f.max}.`;
    } else if (typeof v !== "string" || !f.choices.some((c) => c.value === v))
      return `${f.label} is not one of the listed choices.`;
  }
  return def.check?.(p) ?? null;
}
/** Canonical text for a variation: every field, in catalogue order. Contains conditions only, never an answer. */
export const encodeVariation = (def: CaseDef, p: Params) =>
  def.fields.map((f) => `${f.key}.${p[f.key]}`).join("_");
export const isDefault = (def: CaseDef, p: Params) =>
  encodeVariation(def, p) === encodeVariation(def, def.defaults);
/** Reads a variation from a link. Anything unknown, missing, repeated or out of bounds is rejected as a whole. */
export function decodeVariation(
  def: CaseDef,
  text: string,
): { params: Params } | { error: string } {
  if (text.length > 200) return { error: "too long" };
  const out: Params = {};
  for (const part of text.split("_")) {
    const dot = part.indexOf(".");
    const key = part.slice(0, dot);
    const raw = part.slice(dot + 1);
    const f = def.fields.find((x) => x.key === key);
    if (dot < 1 || !f || key in out) return { error: "unknown or repeated condition" };
    if (f.kind === "int") {
      if (!/^\d{1,10}$/.test(raw)) return { error: `${f.label} is not a whole number` };
      out[key] = Number(raw);
    } else out[key] = raw;
  }
  if (def.fields.some((f) => !(f.key in out))) return { error: "a condition is missing" };
  const problem = checkParams(def, out);
  return problem ? { error: problem } : { params: out };
}
export const recordKey = (def: CaseDef, p: Params) => `${def.id}|${encodeVariation(def, p)}`;

/* ---------- links ---------- */

export type DailySearch = { date?: string; case?: string; v?: string };
export type Resolved = {
  def: CaseDef;
  params: Params;
  mode: "today" | "date" | "case";
  day: string | null;
  notices: string[];
};

/** Turns raw link parameters into a playable case. Invalid input never throws: it falls back and says so. */
export function resolve(search: DailySearch, today: string): Resolved {
  const notices: string[] = [];
  let def: CaseDef | undefined;
  let mode: Resolved["mode"] = "today";
  let day: string | null = today;
  if (search.case !== undefined) {
    def = caseById(search.case);
    if (def) {
      mode = "case";
      day = null;
    } else
      notices.push(
        "That link names a case that is not in the catalogue. Showing today's challenge instead.",
      );
  }
  if (!def && search.date !== undefined) {
    const d = parseDay(search.date);
    if (d) {
      mode = "date";
      day = d;
    } else
      notices.push(
        `That link's date is not a valid day from ${EPOCH} onward. Showing today's challenge instead.`,
      );
  }
  const scheduled = dailyInputs(day ?? today);
  def ??= scheduled.def;
  let params = day ? scheduled.params : def.defaults;
  if (search.v !== undefined) {
    const got = decodeVariation(def, search.v);
    if ("params" in got) params = got.params;
    else notices.push("That link's conditions were invalid. Showing the original challenge.");
  }
  return { def, params, mode, day, notices };
}
/** Search parameters for a stable, spoiler-free link to one case and variation. */
export function caseSearch(def: CaseDef, p: Params): DailySearch {
  return isDefault(def, p) ? { case: def.id } : { case: def.id, v: encodeVariation(def, p) };
}
export function linkFor(origin: string, search: DailySearch) {
  const q = new URLSearchParams();
  if (search.date) q.set("date", search.date);
  if (search.case) q.set("case", search.case);
  if (search.v) q.set("v", search.v);
  const qs = q.toString();
  return `${origin}/daily${qs ? `?${qs}` : ""}`;
}
export function nextCase(def: CaseDef): CaseDef {
  const i = CASES.indexOf(def);
  return CASES[(i + 1) % CASES.length]!;
}

/* ---------- scoring ---------- */

export type Confidence = 0 | 1 | 2 | 3;
export const CONFIDENCE: { value: Confidence; label: string }[] = [
  { value: 1, label: "Guess" },
  { value: 2, label: "Fairly sure" },
  { value: 3, label: "Certain" },
];
/** The stake rule: a right answer wins the confidence staked, a wrong one loses it. No confidence, no stake. */
export const stake = (correct: boolean, confidence: Confidence) =>
  correct ? confidence : confidence === 0 ? 0 : -confidence;
export function grade(outcome: Outcome, choice: OptionId, confidence: Confidence) {
  const correct = outcome.answer === choice;
  return { correct, stake: stake(correct, confidence) };
}

/* ---------- text a person can copy out ---------- */

export function contextLines(c: Context): string[] {
  if (c.kind === "receipt") return c.rows.map((r) => `${r.k}: ${r.v}`);
  if (c.kind === "timeline") return c.events.map((e) => `${e.at}: ${e.text}`);
  return c.lines;
}
/** Public prompt and lettered options only: no answer, no guess, no record, nothing about the player. */
export function aiPrompt(def: CaseDef, p: Params, d: Data): string {
  const c = def.context(p, d);
  return [
    `What happens next? Case: ${def.title} (${def.domain})`,
    "",
    def.question(p),
    "",
    `${c.title}:`,
    ...contextLines(c).map((l) => (c.kind === "code" ? `    ${l}` : `- ${l}`)),
    ...(c.footer ? [c.footer] : []),
    "",
    "Options:",
    ...def.options(p).map((o) => `${LETTERS[o.id]}. ${o.label}`),
    "",
    "Reply with one letter only: A, B or C.",
  ].join("\n");
}
export function parseLetter(text: string): OptionId | null {
  const m = /^\s*\(?([abc])\)?[.:)]?\s*$/i.exec(text);
  return m ? (m[1]!.toLowerCase() as OptionId) : null;
}

export const EVIDENCE_LABEL = {
  simulated: "Simulated here",
  recorded: "Recorded",
  lean: "Simulated here, provable on your device",
} as const;

export type ReceiptInput = {
  def: CaseDef;
  params: Params;
  data: Data;
  outcome: Outcome;
  day: string | null;
  link: string;
  first?: { choice: OptionId; confidence: Confidence; correct: boolean; at: string };
  ai?: { letter: OptionId; name?: string | undefined };
  at: string;
};
/** A plain text evidence receipt. Deterministic for the same inputs apart from the stated time. */
export function receiptText(r: ReceiptInput): string {
  const opts = r.def.options(r.params);
  const label = (id: OptionId) => `${LETTERS[id]}. ${opts.find((o) => o.id === id)?.label ?? ""}`;
  const c = r.def.context(r.params, r.data);
  return [
    "??? WHAT HAPPENS NEXT? EVIDENCE RECEIPT",
    "=======================================",
    `Case: ${r.def.title} [${r.def.id}]`,
    `Domain: ${r.def.domain}`,
    ...(r.day ? [`Daily challenge for: ${r.day} (UTC)`] : []),
    `Variation: ${encodeVariation(r.def, r.params)}${isDefault(r.def, r.params) ? " (standard)" : " (changed conditions)"}`,
    `Link to the unsolved question: ${r.link}`,
    "",
    "QUESTION",
    r.def.question(r.params),
    "",
    `ORIGINAL INPUTS (${c.title})`,
    ...contextLines(c).map((l) => `  ${l}`),
    "",
    "CONDITIONS",
    ...r.def.fields.map(
      (f) =>
        `  ${f.label}: ${f.kind === "choice" ? fieldChoiceLabel(r.def, f.key, String(r.params[f.key])) : r.params[f.key]}${f.kind === "int" && f.unit ? ` ${f.unit}` : ""}`,
    ),
    "",
    "TRACE",
    ...r.outcome.steps.map((s, i) => `  ${String(i + 1).padStart(2, "0")}  ${s.label}: ${s.value}`),
    "",
    `RESULT: ${label(r.outcome.answer)}`,
    r.outcome.why,
    "",
    `EVIDENCE: ${EVIDENCE_LABEL[r.def.evidence]}`,
    r.def.evidenceNote,
    "",
    "SOURCES",
    ...r.def.sources.map((s) => `  ${s.label}: ${s.url}`),
    "",
    "ATTEMPTS",
    r.first
      ? `  Your first attempt: ${label(r.first.choice)} (${r.first.correct ? "right" : "wrong"}${r.first.confidence ? `, confidence ${CONFIDENCE[r.first.confidence - 1]?.label}, stake ${stake(r.first.correct, r.first.confidence)}` : ", no confidence given"}) at ${r.first.at}`
      : "  No counted first attempt for this variation in this browser.",
    ...(r.ai
      ? [
          `  External AI, self-reported by you${r.ai.name ? ` (${r.ai.name})` : ""}: ${label(r.ai.letter)} (${r.ai.letter === r.outcome.answer ? "right" : "wrong"})`,
        ]
      : []),
    "",
    `Made in your browser at ${r.at}. Not signed, not uploaded, and not proof that any real program behaves this way.`,
  ].join("\n");
}

/* ---------- proposing a new case ---------- */

export type Proposal = {
  title: string;
  question: string;
  expected: string;
  rule: string;
  source: string;
};
export function checkProposal(p: Proposal): string | null {
  if (p.title.trim().length < 3) return "Give the case a short title.";
  if (p.question.trim().length < 10) return "Write the question a player would see.";
  if (p.expected.trim().length < 2) return "State the expected outcome for the standard inputs.";
  if (p.rule.trim().length < 10) return "Describe the rule in plain words.";
  let u: URL;
  try {
    u = new URL(p.source.trim());
  } catch {
    return "Add a source link starting with https://";
  }
  if (u.protocol !== "https:" || u.username || u.password)
    return "The source must be a public https link without credentials.";
  return null;
}
const clip = (v: string, max: number) => v.trim().replace(/\s+/g, " ").slice(0, max);
export function proposalTemplate(p: Proposal, repo: string): string {
  return [
    `# Case proposal: ${clip(p.title, 80)}`,
    "",
    "Status: unreviewed. This file is a proposal only. Nothing in it runs anywhere.",
    "",
    "## Question",
    clip(p.question, 300),
    "",
    "## Options",
    "A. ",
    "B. ",
    "C. ",
    "",
    "## Expected outcome for the standard inputs",
    clip(p.expected, 300),
    "",
    "## Rule in plain words",
    clip(p.rule, 600),
    "",
    "## Source",
    clip(p.source, 300),
    "",
    "## Conditions a player may change",
    "| Condition | Allowed range or choices | How it changes the outcome |",
    "| --- | --- | --- |",
    "|  |  |  |",
    "",
    "## What is simulated, recorded or proved",
    "Say which one applies and what the case does not show.",
    "",
    "## How to submit",
    `1. Fork ${repo} and create a branch.`,
    "2. Add one entry to CASES in src/lib/lab/daily/cases.ts. Follow an existing case: bounded fields, a pure run function that computes the outcome and trace from the parameters, an evidence note and the source link.",
    "3. Add tests to src/test/daily.test.ts for the standard inputs and for at least one variation that changes the outcome.",
    "4. Run the tests, then open a pull request and attach this file. A maintainer checks the rule against the source before the case can appear.",
    "",
    "New cases are added at the end of the catalogue. Keep the pinned ROTATION list in engine.ts unchanged so existing daily links keep their case.",
  ].join("\n");
}

/* ---------- Lean ---------- */

/** The exact theorem the checker page pre-fills for an allowlisted puzzle, or null for other cases. */
export function leanTheorem(def: CaseDef, p: Params): string | null {
  if (def.id === "lean-sub") {
    const t = String(p["t"]);
    const a = Number(p["a"]);
    const b = Number(p["b"]);
    return `theorem dailySub :\n    (${a} : ${t === "int" ? "Int" : "Nat"}) - ${b} = ${leanSub(a, b, t)} := by\n  decide`;
  }
  if (def.id === "lean-div")
    return `theorem dailyDiv :\n    (${Number(p["n"])} : Nat) / ${Number(p["d"])} = ${Number(p["claim"])} := by\n  decide`;
  return null;
}
/** Link to the isolated checker. Carries a puzzle name and bounded whole numbers only, never theorem text. */
export function leanHref(def: CaseDef, p: Params): string | null {
  if (def.id === "lean-sub")
    return `/lean-check/index.html?puzzle=sub&t=${String(p["t"])}&a=${Number(p["a"])}&b=${Number(p["b"])}`;
  if (def.id === "lean-div")
    return `/lean-check/index.html?puzzle=div&n=${Number(p["n"])}&d=${Number(p["d"])}&claim=${Number(p["claim"])}`;
  return null;
}
/** Whether the statement sent to the checker is expected to be accepted. */
export const leanExpected = (def: CaseDef, p: Params) =>
  def.id === "lean-div" ? leanDiv(Number(p["n"]), Number(p["d"])) === Number(p["claim"]) : true;

/* ---------- the pinned record ---------- */

const safe = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
/** Picks the counts the recorded case needs out of native.json, refusing anything inconsistent. */
export function nativeRecord(value: unknown): NativeRecord | null {
  const r = (value as { replay?: Record<string, unknown> } | null)?.replay;
  // The baseline replays the original against itself. Only the comparison checks the rebuilt binary.
  const b = r?.["comparison"] as Record<string, unknown> | undefined;
  if (!r || !b || r["originalHash"] === r["candidateHash"]) return null;
  const { program, origin, firstSlot, lastSlot, signatures, capturedAt } = r;
  const transactions = b["transactions"];
  const skipped = b["skipped_deployment"];
  const ab = b["ab_match"];
  const fidelity = b["fidelity"];
  const lamports = b["lamports"];
  if (typeof program !== "string" || typeof origin !== "string" || typeof capturedAt !== "string")
    return null;
  if (![firstSlot, lastSlot, signatures, transactions, skipped, ab, fidelity, lamports].every(safe))
    return null;
  const t = transactions as number;
  if (
    t < 1 ||
    [ab, fidelity, lamports].some((x) => (x as number) > t) ||
    (firstSlot as number) > (lastSlot as number) ||
    t + (skipped as number) !== signatures ||
    b["skipped_missing"] !== 0 ||
    ![r["originalHash"], r["candidateHash"]].every(
      (x) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x),
    )
  )
    return null;
  return {
    program,
    origin,
    capturedAt,
    firstSlot: firstSlot as number,
    lastSlot: lastSlot as number,
    signatures: signatures as number,
    transactions: t,
    skipped_deployment: skipped as number,
    ab_match: ab as number,
    fidelity: fidelity as number,
    lamports: lamports as number,
  };
}
