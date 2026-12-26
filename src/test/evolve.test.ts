// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/lab/lab.functions", () => ({
  capturePage: vi.fn(async () => ({
    ok: false,
    error: "Private and local addresses cannot be read.",
  })),
}));

import { outlineOf, safeLinks, ORIGINAL_SCOPE } from "@/lib/lab/original";
import { datasetFromCsv } from "@/lib/lab/csv";
import { CAP_REACHED, startRun, useRun } from "@/lib/lab/engine";
import {
  buildRelease,
  childChecks,
  diffSpec,
  gatherEvidence,
  mergeCheck,
  releaseHtml,
} from "@/lib/lab/evolve";
import { projectExport, readBackup } from "@/lib/lab/files";
import { GenerateInput } from "@/lib/lab/generate.server";
import { bindRows } from "@/lib/lab/normalize";
import { buildDocument } from "@/lib/lab/sandbox";
import { createProject, forkProject, getLab, setScope, updateProject } from "@/lib/lab/store";
import {
  DEFAULT_CAP,
  ProjectSchema,
  budgetOf,
  type Project,
  type Revision,
  type Spec,
} from "@/lib/lab/types";

void useRun;
const spec = (over: Partial<Spec>): Spec => ({
  title: "T",
  approach: "",
  pattern: "table",
  rowSource: "empty",
  fields: [],
  rows: [],
  titleField: "",
  groupBy: "",
  facets: [],
  inputs: [],
  outputs: [],
  criteria: [],
  template: "",
  ...over,
});
const field = (key: string, type: Spec["fields"][number]["type"] = "text") => ({
  key,
  label: key,
  type,
  options: [],
});
const A = spec({
  title: "Table A",
  pattern: "table",
  fields: [field("name"), field("bytes", "number")],
});
const B = spec({
  title: "Calc B",
  pattern: "calculator",
  fields: [field("name"), field("bytes", "number")],
  inputs: [{ key: "limit", label: "Limit", type: "number", options: [], unit: "" }],
  outputs: [{ label: "Total", expr: "sum_bytes", unit: "" }],
});
const C = spec({
  title: "Finder C",
  pattern: "finder",
  fields: [field("name"), field("bytes", "number")],
  facets: ["name"],
  titleField: "name",
});
const rev = (id: string, specs = [A, B, C]): Revision => ({
  id,
  at: "2026-01-01T00:00:00Z",
  kind: "generate",
  engine: "ai",
  ms: 1,
  specs,
  notes: [],
});
const get = (id: string) => getLab().projects[id] as Project;

/** Stands in for the generation endpoint and records every request body that was really sent. */
function stubService(answer: { specs: Spec[]; unmet?: string } | { fail: string }) {
  const sent: GenerateInput[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      sent.push(GenerateInput.parse(JSON.parse(init.body)));
      const line =
        "fail" in answer
          ? { t: "error", message: answer.fail, code: "x" }
          : { t: "done", model: "test", ms: 3, ...answer };
      return new Response(`${JSON.stringify(line)}\n`, { status: 200 });
    }),
  );
  return sent;
}

beforeEach(() => {
  window.localStorage.clear();
  setScope("reset");
  setScope(null);
});
afterEach(() => vi.unstubAllGlobals());

describe("original reading copy", () => {
  it("places captured headings in the captured text and keeps only web links", () => {
    const o = outlineOf({
      text: "Intro\nPlans\nBasic plan text\nContact\nMail us",
      headings: ["Plans", "Contact", "Not in text"],
    });
    expect(o.blocks).toHaveLength(5);
    expect([...o.at.keys()]).toEqual([1, 3]);
    expect(o.missing).toEqual(["Not in text"]);
    expect(
      safeLinks([
        { text: "ok", href: "https://a.example/x" },
        { text: "js", href: "javascript:alert(1)" },
        { text: "data", href: "data:text/html,x" },
      ]),
    ).toEqual([{ text: "ok", href: "https://a.example/x" }]);
    expect(ORIGINAL_SCOPE).toBe("Text and links captured from one public page");
  });
});

describe("request budget", () => {
  it("gives a new agent a cap of 5 and counts a legacy agent from zero", () => {
    const p = createProject({ task: "t" });
    expect(budgetOf(p)).toMatchObject({ cap: 5, used: 0, left: 5 });
    expect(DEFAULT_CAP).toBe(5);
    expect(budgetOf({})).toMatchObject({ cap: 5, used: 0, left: 5 });
    expect(budgetOf({}).since).toBeUndefined();
  });
  it("deducts once per request that is sent, and persists the count and receipt", async () => {
    const sent = stubService({ specs: [A, B, C] });
    const p = createProject({ task: "compare sizes" });
    expect(await startRun(p.id, { kind: "generate" })).toBe(true);
    expect(sent).toHaveLength(1);
    expect(budgetOf(get(p.id))).toMatchObject({ used: 1, left: 4 });
    expect(get(p.id).events.some((e) => e.label === "AI request 1 of 5 sent")).toBe(true);
    const saved = JSON.parse(window.localStorage.getItem("qqq.lab.v1") ?? "{}") as {
      projects: Record<string, Project>;
    };
    expect(saved.projects[p.id]?.budget).toMatchObject({ cap: 5, used: 1 });
    expect(ProjectSchema.parse(JSON.parse(projectExport(get(p.id))).project).budget?.used).toBe(1);
  });
  it("counts a sent request that the service fails, but not local mode or a rejected source", async () => {
    const sent = stubService({ fail: "The AI service is busy." });
    const p = createProject({ task: "t", dataset: datasetFromCsv("a.csv", "name,bytes\ncow,5") });
    expect(await startRun(p.id, { kind: "generate" })).toBe(false);
    expect(budgetOf(get(p.id)).used).toBe(1);
    expect(await startRun(p.id, { kind: "local" })).toBe(true);
    expect(budgetOf(get(p.id)).used).toBe(1);
    const q = createProject({ task: "t", url: "https://10.0.0.1/" });
    expect(await startRun(q.id, { kind: "generate" })).toBe(false);
    expect(budgetOf(get(q.id)).used).toBe(0);
    expect(sent).toHaveLength(1);
  });
  it("blocks every AI path at zero without sending, keeps local mode, and resumes when the cap is raised", async () => {
    const sent = stubService({ specs: [A, B, C] });
    const p = createProject({ task: "t", dataset: datasetFromCsv("a.csv", "name,bytes\ncow,5") });
    updateProject(p.id, (x) => ({ ...x, budget: { cap: 1, used: 0, log: [] } }));
    expect(await startRun(p.id, { kind: "generate" })).toBe(true);
    const r1 = get(p.id).currentRevision as string;
    updateProject(p.id, (x) => ({
      ...x,
      winner: { revisionId: r1, variant: 1, at: "2026-01-01T00:00:00Z" },
    }));
    for (const request of [
      { kind: "retry" as const },
      { kind: "follow-up" as const, instruction: "x" },
      { kind: "combine" as const, combine: { a: 0, b: 1, keepA: "x", keepB: "y" } },
      { kind: "challenge" as const, baseRevision: r1, focus: 1, instruction: "faster" },
      { kind: "repair" as const, baseRevision: r1, evidence: ["A failed"] },
    ]) {
      expect(await startRun(p.id, request)).toBe(false);
    }
    expect(sent).toHaveLength(1);
    expect(budgetOf(get(p.id))).toMatchObject({ used: 1, left: 0 });
    expect(get(p.id).currentRevision).toBe(r1);
    expect(CAP_REACHED).toMatch(/nothing was sent/);
    expect(await startRun(p.id, { kind: "local" })).toBe(true);
    expect(get(p.id).winner?.revisionId).toBe(r1);
    updateProject(p.id, (x) => ({ ...x, budget: { ...budgetOf(x), cap: 2 } }));
    expect(await startRun(p.id, { kind: "retry" })).toBe(true);
    expect(sent).toHaveLength(2);
    expect(budgetOf(get(p.id)).left).toBe(0);
  });
  it("starts a fork with its own fresh budget", async () => {
    stubService({ specs: [A, B, C] });
    const p = createProject({ task: "t" });
    await startRun(p.id, { kind: "generate" });
    expect(budgetOf(forkProject(get(p.id)))).toMatchObject({ cap: 5, used: 0 });
  });
});

describe("combine", () => {
  it("sends both chosen outlines with the keep notes, records both parents and keeps the winner", async () => {
    const merged = spec({
      title: "Merged",
      pattern: "calculator",
      fields: [field("name")],
      inputs: B.inputs,
      outputs: B.outputs,
    });
    const sent = stubService({
      specs: [merged, A, C],
      unmet: "The star shortlist from C could not be kept.",
    });
    const ds = datasetFromCsv("g.csv", "name,bytes\ncow-field.webp,228708\ncow-test.webp,265886");
    const p = createProject({ task: "compare", dataset: ds });
    updateProject(p.id, (x) => ({
      ...x,
      revisions: [rev("r1")],
      currentRevision: "r1",
      winner: { revisionId: "r1", variant: 0, at: "2026-01-01T00:00:00Z" },
    }));
    expect(
      await startRun(p.id, {
        kind: "combine",
        baseRevision: "r1",
        combine: { a: 1, b: 2, keepA: "the total", keepB: "the shortlist" },
      }),
    ).toBe(true);
    expect(sent[0]?.base?.map((s) => s.title)).toEqual(["Calc B", "Finder C"]);
    expect(sent[0]?.merge).toEqual({ labels: ["B", "C"], keep: ["the total", "the shortlist"] });
    expect(sent[0]?.task).toBe("compare");
    expect(sent[0]?.dataset?.columns).toEqual(["name", "bytes"]);
    const q = get(p.id);
    const made = q.revisions[1] as Revision;
    expect(q.revisions).toHaveLength(2);
    expect(made.kind).toBe("combine");
    expect(made.parents).toEqual([
      { revision: "r1", version: 1, variant: 1 },
      { revision: "r1", version: 1, variant: 2 },
    ]);
    expect(made.keep).toEqual(["the total", "the shortlist"]);
    expect(q.winner).toMatchObject({ revisionId: "r1", variant: 0 });
    expect(made.unmet?.[0]).toMatch(/Reported by the AI service: The star shortlist/);
    expect(made.unmet?.some((u) => /Structure check: nothing particular to C/.test(u))).toBe(true);
    // The merged interface is bound to the person's real rows for the sandbox and the export.
    const bound = bindRows(made.specs[0] as Spec, q.dataset);
    expect(bound.rows).toEqual([
      ["cow-field.webp", "228708"],
      ["cow-test.webp", "265886"],
    ]);
    expect(buildDocument(bound)).toContain("cow-test.webp");
    expect(
      ProjectSchema.parse(JSON.parse(projectExport(q)).project).revisions[1]?.parents,
    ).toHaveLength(2);
  });
  it("rejects combining an interface with itself before anything is sent", async () => {
    const sent = stubService({ specs: [A, B, C] });
    const p = createProject({ task: "t" });
    updateProject(p.id, (x) => ({ ...x, revisions: [rev("r1")], currentRevision: "r1" }));
    expect(
      await startRun(p.id, { kind: "combine", combine: { a: 1, b: 1, keepA: "x", keepB: "y" } }),
    ).toBe(false);
    expect(sent).toHaveLength(0);
    expect(budgetOf(get(p.id)).used).toBe(0);
  });
  it("reports real field and control differences and what a merge kept", () => {
    const d = diffSpec(A, B);
    expect(d.changed).toContain("pattern: Sortable table to Calculator");
    expect(d.added).toEqual(["input Limit", "result Total"]);
    expect(diffSpec(B, A).removed).toEqual(["input Limit", "result Total"]);
    expect(diffSpec(A, A)).toEqual({ added: [], removed: [], changed: [] });
    const ok = mergeCheck(
      spec({ pattern: "calculator", rowSource: "dataset", inputs: B.inputs, facets: ["name"] }),
      [B, C],
      ["B", "C"],
    );
    expect(ok.unmet).toEqual([]);
    expect(ok.kept[1]).toEqual(["filter:name"]);
  });
});

describe("challenge evidence", () => {
  const withMeasures = () => {
    const p = createProject({ task: "t" });
    updateProject(p.id, (x) => ({
      ...x,
      revisions: [rev("r1")],
      currentRevision: "r1",
      winner: { revisionId: "r1", variant: 1, at: "2026-01-01T00:00:00Z" },
      measures: {
        "r1:0": {
          interactions: 0,
          activeMs: 0,
          trials: [],
          scores: {},
          tests: [
            { name: "Renders", pass: true, status: "pass", detail: "ok" },
            {
              name: "Sort orders rows",
              pass: false,
              status: "skip",
              detail: "fewer than two rows",
            },
          ],
        },
        "r1:1": {
          interactions: 3,
          activeMs: 10,
          scores: { "Fewer steps": 2 },
          trials: [
            { at: "2026-01-01T00:00:00Z", ms: 12000, completed: true },
            { at: "2026-01-01T00:00:00Z", ms: 30000, completed: false },
          ],
          tests: [
            { name: "Formula: Total", pass: false, status: "fail", detail: "gives Infinity" },
          ],
        },
      },
    }));
    return get(p.id);
  };
  it("uses only recorded failures, scores and timings, and keeps skipped checks apart", () => {
    const ev = gatherEvidence(withMeasures(), "r1", 1);
    expect(ev).toMatchObject({ failures: 1, ratings: 1, trials: 2, skipped: 1, has: true });
    expect(ev.lines).toContain('B (winner) failed check "Formula: Total": gives Infinity');
    expect(ev.lines).toContain("B (winner) scored by the person: Fewer steps 2/5");
    expect(ev.lines).toContain("B (winner) timed attempts: 1 of 2 completed, median 12.0 s");
    expect(ev.lines.find((l) => l.startsWith("A had 1 checks that could not run"))).toMatch(
      /not counted/,
    );
  });
  it("has no evidence when nothing was recorded, and a skip alone is not evidence", () => {
    const p = createProject({ task: "t" });
    updateProject(p.id, (x) => ({
      ...x,
      revisions: [rev("r1")],
      measures: {
        "r1:0": {
          interactions: 0,
          activeMs: 0,
          trials: [],
          scores: {},
          tests: [{ name: "Sort", pass: false, status: "skip", detail: "no rows" }],
        },
      },
    }));
    expect(gatherEvidence(get(p.id), "r1", 0).has).toBe(false);
  });
  it("sends the evidence, records it with the lineage and never moves the winner", async () => {
    const sent = stubService({ specs: [B, A, C] });
    const p = withMeasures();
    const ev = gatherEvidence(p, "r1", 1);
    expect(
      await startRun(p.id, {
        kind: "challenge",
        baseRevision: "r1",
        focus: 1,
        evidence: ev.lines,
        instruction: "under 20 seconds",
      }),
    ).toBe(true);
    expect(sent[0]).toMatchObject({ mode: "challenge", focus: 1, instruction: "under 20 seconds" });
    expect(sent[0]?.evidence).toEqual(ev.lines);
    const q = get(p.id);
    expect(q.revisions[1]).toMatchObject({
      kind: "challenge",
      parents: [{ revision: "r1", version: 1, variant: 1 }],
      evidence: ev.lines,
    });
    expect(q.winner).toMatchObject({ revisionId: "r1", variant: 1 });
    expect(q.memory).toEqual([]);
    expect(childChecks(q, q.revisions[1] as Revision)).toEqual({ reported: false, failures: [] });
    expect(childChecks(q, q.revisions[0] as Revision).reported).toBe(false);
  });
});

describe("release", () => {
  const ready = () => {
    const p = createProject({
      task: "secret task about Acme",
      dataset: datasetFromCsv("clients.csv", "name,bytes\nPRIVATE-ROW-ONE,5\nPRIVATE-ROW-TWO,7"),
    });
    const dataSpec = { ...A, rowSource: "dataset" as const };
    updateProject(p.id, (x) => ({
      ...x,
      memory: ["secret memory"],
      revisions: [rev("r1", [dataSpec, B, C])],
      currentRevision: "r1",
      winner: { revisionId: "r1", variant: 0, at: "2026-01-01T00:00:00Z" },
      states: { "r1:0": { rows: [["EDITED-CELL", "9"]] } },
    }));
    return get(p.id);
  };
  it("releases only the winner with blank data by default", () => {
    const p = ready();
    const out = buildRelease(p, {
      author: "Mo Cow",
      licence: "Free to use <b>with</b> credit",
      includeData: false,
    });
    const text = JSON.stringify(out.record) + out.html;
    for (const secret of [
      "PRIVATE-ROW",
      "EDITED-CELL",
      "secret task",
      "secret memory",
      "clients.csv",
      "Calc B",
      "Finder C",
    ])
      expect(text).not.toContain(secret);
    expect(out.record.revisions).toHaveLength(1);
    expect(out.record.revisions[0]?.specs).toHaveLength(1);
    expect(out.record.dataset).toBeUndefined();
    expect(out.record.states).toEqual({});
    expect(out.record.release).toMatchObject({
      of: p.id,
      version: 1,
      author: "Mo Cow",
      includesData: false,
    });
    expect(out.fileSpec.rows).toEqual([]);
    expect(out.html).toContain("Release v1");
    expect(out.html).toContain("by Mo Cow");
    expect(out.html).toContain("Free to use &lt;b&gt;with&lt;/b&gt; credit");
    expect(out.html).toContain("default-src 'none'");
    expect(ProjectSchema.parse(JSON.parse(JSON.stringify(out.record))).release?.version).toBe(1);
    expect(releaseHtml(out.record)).toContain("starts with blank data");
  });
  it("includes rows and edits only when chosen, numbers versions, and needs a winner and an author", () => {
    const p = ready();
    const out = buildRelease(
      { ...p, releases: 1 },
      { author: "Mo", licence: "", includeData: true },
    );
    expect(out.record.release).toMatchObject({ version: 2, includesData: true });
    expect(out.html).toContain("PRIVATE-ROW-ONE");
    expect(out.html).toContain("EDITED-CELL");
    expect(out.html).not.toContain("secret task");
    expect(() => buildRelease(p, { author: " ", licence: "", includeData: false })).toThrow(
      /author/,
    );
    const { winner: _w, ...none } = p;
    expect(() => buildRelease(none, { author: "Mo", licence: "", includeData: false })).toThrow(
      /winner/,
    );
  });
  it("never runs AI for a release and a backup of it stays a release", async () => {
    const sent = stubService({ specs: [A, B, C] });
    const out = buildRelease(ready(), { author: "Mo", licence: "", includeData: false });
    getLab();
    const { putProject } = await import("@/lib/lab/store");
    putProject(out.record);
    expect(await startRun(out.record.id, { kind: "retry" })).toBe(false);
    expect(sent).toHaveLength(0);
    const back = readBackup(JSON.parse(projectExport(out.record)) as { qqq: string }, "r.json");
    expect(back.kind === "project" && back.project.release?.author).toBe("Mo");
  });
});
