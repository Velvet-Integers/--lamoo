// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import runtime from "@/lib/lab/runtime.js?raw";
import { cell, gammaFor } from "@/lib/lab/ascii";
import { datasetFromCsv, detectDelimiter, parseDelimited, uniqueKeys } from "@/lib/lab/csv";
import { readBackup, projectExport } from "@/lib/lab/files";
import { FRAMES, frameCount, wrapIndex } from "@/lib/lab/gallery";
import { buildLocalSpecs } from "@/lib/lab/local-engine";
import { bindRows, normalizeSpec } from "@/lib/lab/normalize";
import {
  createProject,
  forkProject,
  getLab,
  guestWork,
  adoptGuestWork,
  pruneRevisions,
  setScope,
  updateProject,
} from "@/lib/lab/store";
import {
  LIMITS,
  SpecSchema,
  clampSpec,
  tally,
  truncationNote,
  type Revision,
  type Spec,
  type TestResult,
} from "@/lib/lab/types";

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
const rev = (
  id: string,
  specs: Spec[] = [spec({}), spec({ title: "B" }), spec({ title: "C" })],
): Revision => ({
  id,
  at: "2026-01-01T00:00:00Z",
  kind: "generate",
  engine: "local",
  ms: 1,
  specs,
  notes: [],
});

/** Runs the real sandbox runtime against a spec and returns the self checks it posts. */
function selfChecks(s: Spec, state?: unknown): TestResult[] {
  document.body.innerHTML = '<div id="app"></div>';
  const w = window as unknown as Record<string, unknown>;
  w["__SPEC__"] = s;
  if (state === undefined) delete w["__STATE__"];
  else w["__STATE__"] = state;
  let tests: TestResult[] = [];
  const parent = {
    postMessage: (m: { type?: string; tests?: TestResult[] }) => {
      if (m?.type === "ready" && m.tests) tests = m.tests;
    },
  };
  Object.defineProperty(window, "parent", { value: parent, configurable: true });
  try {
    new Function(runtime)();
  } finally {
    Object.defineProperty(window, "parent", { value: window, configurable: true });
  }
  return tests;
}
const status = (tests: TestResult[], name: string) =>
  tests.find((t) => t.name.startsWith(name))?.status;

describe("gallery", () => {
  it("holds the five stills once each, original first, and wraps both ways", () => {
    expect(FRAMES.map((f) => f.caption)).toEqual([
      "The question",
      "The clue",
      "The build",
      "The test",
      "The release",
    ]);
    expect(new Set(FRAMES.map((f) => f.src)).size).toBe(5);
    expect(FRAMES.every((f) => f.src.startsWith("/frames/"))).toBe(true);
    expect(frameCount(0)).toBe("01 / 05");
    expect(wrapIndex(5)).toBe(0);
    expect(wrapIndex(-1)).toBe(4);
  });
  it("maps luminance to denser glyphs and marks orange pixels", () => {
    expect(cell(0, 0, 0, 0, 0, 1).glyph).toBe(" ");
    expect(cell(255, 255, 255, 6, 0, 1).glyph).toBe("@");
    expect(cell(255, 255, 255, 6, 0, 1).color).toBe("#fff6d9");
    expect(cell(230, 90, 40, 6, 0, 1).color).toBe("#ff8350");
    expect(gammaFor(new Array(112 * 72 * 4).fill(0))).toBe(0.52);
    expect(gammaFor(new Array(112 * 72 * 4).fill(255))).toBe(1);
  });
});

describe("delimited files", () => {
  it("ignores separators inside quoted headers", () => {
    const ds = datasetFromCsv("g.csv", '"name;exhibit;title",bytes\ncow-field.webp,228708');
    expect(ds.columns).toEqual(["name;exhibit;title", "bytes"]);
    expect(ds.rows).toEqual([["cow-field.webp", "228708"]]);
  });
  it("handles a BOM, escaped quotes and CR, LF and CRLF line ends", () => {
    expect(detectDelimiter('"a ""x;y;z"" b",c,d\n1;2;3;4;5')).toBe(",");
    expect(parseDelimited('\ufeffa;b\r\n"1;""x""";2\r3;4\n5;6')).toEqual([
      ["a", "b"],
      ['1;"x"', "2"],
      ["3", "4"],
      ["5", "6"],
    ]);
    expect(datasetFromCsv("b.csv", "\ufeffname,size\nA,1").columns).toEqual(["name", "size"]);
  });
  it("never produces duplicate keys", () => {
    expect(uniqueKeys(["name", "name", "name_2"])).toEqual(["name", "name_3", "name_2"]);
    const long = "x".repeat(90);
    const keys = uniqueKeys([long, long, `${long}y`, ""]);
    expect(new Set(keys).size).toBe(4);
    expect(keys.every((k) => k.length <= LIMITS.key)).toBe(true);
    const ds = datasetFromCsv("d.csv", "name,name,name_2\n1,2,3");
    expect(new Set(ds.columns).size).toBe(3);
    expect(ds.rows[0]).toEqual(["1", "2", "3"]);
  });
  it("rejects an unterminated quote explicitly", () => {
    expect(() => parseDelimited('a,b\n"open,2\n3,4')).toThrow(/never closed/);
    expect(() => datasetFromCsv("q.csv", 'a,b\n1,"x')).toThrow(/line 2/);
  });
  it("keeps the human label and flags every kind of truncation", () => {
    const header = `${"Very long heading ".repeat(8)},b`;
    const ds = datasetFromCsv("t.csv", `${header}\n${"z".repeat(LIMITS.cell + 5)},1`);
    expect(ds.columns[0]?.length).toBe(LIMITS.key);
    expect(ds.labels?.[0]?.length).toBe(LIMITS.label);
    expect(ds.rows[0]?.[0]?.length).toBe(LIMITS.cell);
    expect(ds.truncation).toEqual({ rows: 0, columns: 0, cells: 1, headers: 1 });
    expect(ds.truncated).toBe(true);
    expect(truncationNote(ds)).toMatch(/1 long cell was cut.*1 long column name was shortened/);
    const many = datasetFromCsv(
      "m.csv",
      ["a", ...Array.from({ length: LIMITS.datasetRows + 3 }, (_, i) => String(i))].join("\n"),
    );
    expect(many.truncation?.rows).toBe(3);
  });
});

describe("limits agree end to end", () => {
  it("keeps a dataset calculator that needs no manual inputs", () => {
    const ds = datasetFromCsv("bytes.csv", "name,bytes\nA,5\nB,7");
    const result = normalizeSpec(
      spec({
        pattern: "calculator",
        rowSource: "dataset",
        fields: [{ key: "bytes", label: "Bytes", type: "number", options: [] }],
        outputs: [{ label: "Total", expr: "sum_bytes", unit: "bytes" }],
      }),
      { dataset: ds },
    );
    expect(result.spec.pattern).toBe("calculator");
    expect(result.spec.outputs[0]?.expr).toBe("sum_bytes");
    expect(result.spec.rows).toHaveLength(2);
  });

  const wide = () => {
    const cols = Array.from({ length: LIMITS.datasetCols }, (_, i) => `c${i + 1}`);
    const rows = Array.from({ length: LIMITS.datasetRows }, (_, r) =>
      cols.map((_, c) => `${r}-${c}`),
    );
    return datasetFromCsv("wide.csv", [cols.join(","), ...rows.map((r) => r.join(","))].join("\n"));
  };
  it("a 30 column, 500 row file survives local mode and validation whole", () => {
    expect(LIMITS.specFields).toBe(LIMITS.datasetCols);
    expect(LIMITS.specRows).toBe(LIMITS.datasetRows);
    const ds = wide();
    expect(ds.truncated).toBe(false);
    for (const s of buildLocalSpecs("wide", ds)) {
      const { spec: out } = normalizeSpec(s, { dataset: ds });
      expect(out.fields).toHaveLength(30);
      expect(out.rows).toHaveLength(500);
      expect(out.rows[499]?.[29]).toBe("499-29");
      expect(SpecSchema.safeParse(out).success).toBe(true);
    }
  });
  it("keeps columns the designer left out, and all rows", () => {
    const ds = datasetFromCsv("f.csv", "name,price,stock\nA,1,5\nB,2,6");
    const { spec: out } = normalizeSpec(
      spec({
        rowSource: "dataset",
        fields: [{ key: "PRICE", label: "Cost", type: "number", options: [] }],
      }),
      { dataset: ds },
    );
    expect(out.fields.map((f) => f.key)).toEqual(["price", "name", "stock"]);
    expect(out.fields[0]?.label).toBe("Cost");
    expect(out.rows).toEqual([
      ["1", "A", "5"],
      ["2", "B", "6"],
    ]);
  });
  it("does not drop the data for a form-only spec", () => {
    const ds = datasetFromCsv("f.csv", "name,price\nA,1\nB,2");
    const form = spec({
      pattern: "form",
      rowSource: "empty",
      inputs: [
        { key: "name", label: "Name", type: "text", options: [], unit: "" },
        { key: "reason", label: "Reason", type: "text", options: [], unit: "" },
      ],
      template: "{{name}}: {{reason}}",
    });
    const { spec: out } = normalizeSpec(form, { dataset: ds });
    expect(out.rowSource).toBe("dataset");
    expect(out.fields.map((f) => f.key)).toEqual(["name", "price", "reason"]);
    expect(out.rows).toEqual([
      ["A", "1", ""],
      ["B", "2", ""],
    ]);
    expect(bindRows({ ...out, rows: [] }, ds).rows).toEqual(out.rows);
  });
  it("cuts an oversized model answer down to capacity instead of failing", () => {
    const big = spec({
      title: "t".repeat(200),
      fields: Array.from({ length: 40 }, (_, i) => ({
        key: `k${i}`.padEnd(80, "x"),
        label: "l".repeat(120),
        type: "choice" as const,
        options: Array.from({ length: 20 }, () => "o".repeat(90)),
      })),
      criteria: [{ label: "c", weight: 9 }],
    });
    expect(SpecSchema.safeParse(big).success).toBe(false);
    const cut = SpecSchema.parse(clampSpec(big));
    expect(cut.fields).toHaveLength(LIMITS.specFields);
    expect(cut.fields[0]?.options).toHaveLength(LIMITS.options);
    expect(cut.fields[0]?.options[0]).toHaveLength(LIMITS.option);
    expect(cut.criteria[0]?.weight).toBe(5);
  });
});

describe("backups", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setScope("reset");
    setScope(null);
  });
  it("round trips a real export and rejects malformed ones", () => {
    const p = createProject({ task: "track tasks", dataset: datasetFromCsv("a.csv", "a,b\n1,2") });
    updateProject(p.id, (x) => ({
      ...x,
      revisions: [rev("r1")],
      currentRevision: "r1",
      winner: { revisionId: "r1", variant: 2, at: "2026-01-01T00:00:00Z" },
    }));
    const good = JSON.parse(projectExport(getLab().projects[p.id]!)) as {
      qqq: string;
      project: Record<string, unknown>;
    };
    const back = readBackup(good, "a.json");
    expect(back.kind).toBe("project");
    if (back.kind === "project") {
      expect(back.project.id).not.toBe(p.id);
      expect(back.project.winner?.variant).toBe(2);
      expect(back.project.dataset?.rows).toEqual([["1", "2"]]);
    }
    const bad: unknown[] = [
      { ...good, project: { ...good.project, revisions: "nope" } },
      { ...good, project: { ...good.project, revisions: [{ id: "r1" }] } },
      { ...good, project: { ...good.project, currentRevision: "missing" } },
      {
        ...good,
        project: { ...good.project, winner: { revisionId: "gone", variant: 0, at: "x" } },
      },
      {
        ...good,
        project: {
          ...good.project,
          dataset: {
            name: "a",
            columns: ["a", "a"],
            rows: [["1", "2"]],
            totalRows: 1,
            truncated: false,
          },
        },
      },
      {
        ...good,
        project: {
          ...good.project,
          dataset: {
            name: "a",
            columns: ["a", "b"],
            rows: [["1"]],
            totalRows: 1,
            truncated: false,
          },
        },
      },
      { ...good, project: { ...good.project, measures: { "r1:0": { trials: "x" } } } },
      { qqq: "project" },
      { qqq: "experiment", experiment: { id: "e" } },
      { qqq: "something-else" },
    ];
    for (const b of bad)
      expect(
        () => readBackup(b as Parameters<typeof readBackup>[0], "bad.json"),
        JSON.stringify(b).slice(0, 80),
      ).toThrow();
  });
});

describe("forks and pruning", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setScope("reset");
    setScope(null);
  });
  it("forks the chosen B or C interface, with its edits and lineage", () => {
    const p = createProject({ task: "t" });
    updateProject(p.id, (x) => ({
      ...x,
      revisions: [rev("r1"), rev("r2")],
      currentRevision: "r2",
      winner: { revisionId: "r2", variant: 2, at: "2026-01-01T00:00:00Z" },
      states: { "r1:0": { old: 1 }, "r2:1": { b: "edited" }, "r2:2": { c: "edited" } },
    }));
    const src = getLab().projects[p.id]!;
    const c = forkProject(src, { revisionId: "r2", variant: 2 });
    expect(c.revisions).toHaveLength(1);
    const r = c.revisions[0]!;
    expect(c.focus).toBe(2);
    expect(c.currentRevision).toBe(r.id);
    expect(r.specs[2]?.title).toBe("C");
    expect(r.lineage).toEqual({ project: p.id, revision: "r2", variant: 2, version: 2 });
    expect(c.states).toEqual({ [`${r.id}:1`]: { b: "edited" }, [`${r.id}:2`]: { c: "edited" } });
    expect(c.winner).toMatchObject({ revisionId: r.id, variant: 2 });
    const b = forkProject(src, { revisionId: "r2", variant: 1 });
    expect(b.focus).toBe(1);
    expect(b.events[0]?.label).toContain("interface B of v2");
    const whole = forkProject(src);
    expect(whole.revisions.map((x) => x.id)).toEqual(["r1", "r2"]);
    expect(whole.winner).toEqual(src.winner);
    expect(whole.states).toEqual(src.states);
    expect(whole.focus).toBeUndefined();
  });
  it("never prunes the winning revision", () => {
    const revs = Array.from({ length: 15 }, (_, i) => rev(`r${i}`));
    const kept = pruneRevisions(revs, ["r14", "r1"], 12).map((r) => r.id);
    expect(kept).toHaveLength(12);
    expect(kept).toContain("r1");
    expect(kept).toContain("r14");
    expect(kept).not.toContain("r0");
    expect(pruneRevisions(revs.slice(0, 5), [], 12)).toHaveLength(5);
  });
});

describe("accounts and guest work stay apart", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setScope("reset");
    setScope(null);
  });
  it("shows nothing from one person to the next, and uploads guest work only on request", () => {
    const g = createProject({ task: "guest task" });
    setScope("user-a");
    expect(Object.keys(getLab().projects)).toEqual([]);
    const a = createProject({ task: "private to a" });
    expect(guestWork()).toEqual({ projects: 1, experiments: 0 });
    setScope("user-b", true);
    expect(Object.keys(getLab().projects)).toEqual([]);
    expect(window.localStorage.getItem("qqq.lab.v1.u.user-a")).toBeNull();
    setScope(null, true);
    expect(Object.keys(getLab().projects)).toEqual([g.id]);
    expect(JSON.stringify(window.localStorage)).not.toContain(a.id);
    setScope("user-b");
    expect(adoptGuestWork()).toBe(1);
    expect(Object.keys(getLab().projects)).toEqual([g.id]);
    expect(guestWork().projects).toBe(0);
  });
});

describe("self checks", () => {
  it("reports a check that cannot run as skipped, outside the totals", () => {
    const empty = selfChecks(
      spec({
        pattern: "table",
        fields: [{ key: "item", label: "Item", type: "text", options: [] }],
      }),
    );
    expect(status(empty, "Keeps every supplied row")).toBe("skip");
    expect(status(empty, "Search narrows results")).toBe("skip");
    expect(status(empty, "Sort orders rows")).toBe("skip");
    expect(empty.filter((t) => t.status === "skip").every((t) => !t.pass)).toBe(true);
    const sum = tally(empty);
    expect(sum.skipped).toBe(3);
    expect(sum.ran).toBe(empty.length - 3);
    expect(sum.passed).toBe(sum.ran);
    const filled = selfChecks(
      spec({
        pattern: "table",
        rowSource: "dataset",
        fields: [{ key: "item", label: "Item", type: "text", options: [] }],
        rows: [["b"], ["a"]],
      }),
    );
    expect(tally(filled)).toMatchObject({ skipped: 0, failed: 0 });
    const matrix = selfChecks(
      spec({
        pattern: "matrix",
        fields: [{ key: "o", label: "O", type: "text", options: [] }],
        criteria: [{ label: "x", weight: 1 }],
      }),
    );
    expect(status(matrix, "Weighted score arithmetic")).toBe("skip");
  });
  it("fails formulas that give Infinity or NaN and forms with unknown keys", () => {
    const inputs = [{ key: "a", label: "A", type: "number" as const, options: [], unit: "" }];
    const calc = selfChecks(
      spec({
        pattern: "calculator",
        inputs,
        outputs: [
          { label: "ok", expr: "a * 3", unit: "" },
          { label: "inf", expr: "a / (a - 2)", unit: "" },
          { label: "nan", expr: "sqrt(0 - a)", unit: "" },
          { label: "bad", expr: "a + nope", unit: "" },
        ],
      }),
    );
    expect(status(calc, "Formula: ok")).toBe("pass");
    expect(status(calc, "Formula: inf")).toBe("fail");
    expect(status(calc, "Formula: nan")).toBe("fail");
    expect(status(calc, "Formula: bad")).toBe("fail");
    expect(calc.find((t) => t.name === "Formula: inf")?.detail).toMatch(/Infinity/);
    const form = selfChecks(
      spec({
        pattern: "form",
        inputs: [{ key: "who", label: "Who", type: "text", options: [], unit: "" }],
        template: "Dear {{who}}, about {{topic}}",
      }),
    );
    expect(status(form, "Template uses known inputs")).toBe("fail");
    expect(tally(form).failed).toBe(1);
    const good = selfChecks(
      spec({
        pattern: "form",
        inputs: [{ key: "who", label: "Who", type: "text", options: [], unit: "" }],
        template: "Dear {{who}}",
      }),
    );
    expect(status(good, "Template uses known inputs")).toBe("pass");
  });
  it("counts old results without a status by their pass flag", () => {
    expect(
      tally([
        { name: "a", pass: true, detail: "" },
        { name: "b", pass: false, detail: "" },
      ]),
    ).toEqual({ passed: 1, failed: 1, skipped: 0, ran: 2 });
  });
});
