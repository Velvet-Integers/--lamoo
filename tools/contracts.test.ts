import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";
import { datasetFromCsv } from "@/lib/lab/csv";
import { buildRelease } from "@/lib/lab/evolve";
import { buildLocalSpecs } from "@/lib/lab/local-engine";
import { buildDocument } from "@/lib/lab/sandbox";
import { summarize, trialsCsv, estimateSaving } from "@/lib/lab/stats";
import { createProject } from "@/lib/lab/store";
import type { Trial, Project } from "@/lib/lab/types";

const dir = mkdtempSync(join(tmpdir(), "question-lab-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const now = new Date().toISOString();

function cli(command: string, args: string[]) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 55000 });
  if (result.error) throw result.error;
  return result;
}

describe("TypeScript Trials CSV → Java report", () => {
  function trial(
    variant: string,
    seconds: number,
    correct: number,
    total: number,
    completed = true,
  ): Trial {
    return {
      id: crypto.randomUUID(),
      at: now,
      variant,
      tester: 'private, "reviewer"',
      completed,
      correct,
      total,
      seconds,
      timing: "manual",
      note: "private note\r\non two lines; λ",
    };
  }
  function run(csv: string, ...args: string[]) {
    const input = join(dir, "trials.csv");
    writeFileSync(input, csv);
    return cli("java", ["tools/trials/TrialReport.java", input, ...args]);
  }

  it("reproduces app medians, pooled accuracy and cost estimates, omitting identities", () => {
    const trials = [
      trial("Baseline", 50, 0, 0),
      trial("A", 25, 3, 4),
      trial("Baseline", 60, 0, 0),
      trial("A", 300, 1, 1, false),
      trial("B", 120, 0, 0, false),
      trial("C", 85, 1, 2),
    ];
    const report = run("\ufeff" + trialsCsv(trials) + "\r\n", "120", "36");
    expect(report.status, report.stderr).toBe(0);
    const rows = report.stdout.trim().split(/\r?\n/).slice(1);
    expect(rows).toHaveLength(4);
    for (const [i, name] of ["Baseline", "A", "B", "C"].entries()) {
      const v = summarize(name, trials);
      const delta =
        i === 0
          ? undefined
          : estimateSaving(summarize("Baseline", trials).medianSeconds, v.medianSeconds, 120, 36);
      expect(rows[i]!.split(",")).toEqual([
        name,
        String(v.trials),
        String(v.completed),
        (v.completionRate! * 100).toFixed(2),
        v.accuracy == null ? "" : (v.accuracy * 100).toFixed(2),
        v.medianSeconds?.toFixed(2) ?? "",
        delta?.hours.toFixed(2) ?? "",
        delta?.money?.toFixed(2) ?? "",
      ]);
    }
    expect(report.stdout + report.stderr).not.toContain("private");
  });

  it("leaves estimates blank without a baseline or assumptions", () => {
    const report = run(trialsCsv([trial("A", 0, 0, 0)]));
    expect(report.status, report.stderr).toBe(0);
    expect(report.stdout.trim().split(/\r?\n/).at(-1)).toBe("A,1,1,100.00,,0.00,,");
  });

  for (const [kind, csv] of [
    ["invalid counts", trialsCsv([trial("A", 1, 11, 10)])],
    ["a broken quoted field", trialsCsv([trial("B", 1, 0, 0)]).slice(0, -1)],
    ["an unexpected header", "private,unrelated,header"],
  ] as const) {
    it("rejects " + kind + " without echoing raw input", () => {
      const report = run(csv);
      expect(report.status).toBe(2);
      expect(report.stdout).toBe("");
      expect(report.stderr).not.toContain("private");
    });
  }
});

describe("TypeScript release HTML → Rust inspector", () => {
  const dataset = datasetFromCsv(
    "gallery-inventory.csv",
    readFileSync("docs/gallery-inventory.csv", "utf8"),
  );
  const task = "Review ;window.__STATE__= in a title";
  const specs = buildLocalSpecs(task, dataset);
  const project: Project = {
    ...createProject({ task, dataset }),
    revisions: [{ id: "test", at: now, kind: "local", engine: "local", ms: 0, specs, notes: [] }],
    winner: { revisionId: "test", variant: 0, at: now },
    states: { "test:0": { note: "private </script> · do not print" } },
  };
  function release(includeData: boolean) {
    return buildRelease(project, {
      author: "private · starts with blank data",
      licence: "Review <before release>",
      includeData,
    }).html;
  }
  function run(html: string, strict = false) {
    const path = join(dir, "lab release.html");
    writeFileSync(path, html);
    return cli("cargo", [
      "run",
      "--quiet",
      "--locked",
      "--manifest-path",
      "tools/release-inspector/Cargo.toml",
      "--",
      ...(strict ? ["--require-blank"] : []),
      path,
    ]);
  }
  it("accepts a genuine blank version even with data in the parent project", () => {
    const report = run(release(false), true);
    expect(report.status, report.stderr).toBe(0);
    expect(JSON.parse(report.stdout)).toMatchObject({
      release_version: 1,
      pattern: "table",
      fields: 3,
      includes_data: false,
      saved_state: false,
      row_source: "empty",
      rows: 0,
    });
  });
  it("counts included rows and state, and blocks them under the blank policy", () => {
    const html = release(true);
    const report = run(html);
    expect(report.status, report.stderr).toBe(0);
    expect(JSON.parse(report.stdout)).toMatchObject({
      includes_data: true,
      saved_state: true,
      row_source: "dataset",
      rows: 5,
    });
    expect(report.stdout + report.stderr).not.toMatch(/private|question-cow/);
    expect(run(html, true).status).toBe(3);
  });
  it("rejects a data opt-in under the blank policy even when no rows were imported", () => {
    const empty = { ...project, dataset: { ...dataset, rows: [] }, states: {} };
    const { html } = buildRelease(empty, { author: "Lab", licence: "", includeData: true });
    const report = run(html, true);
    expect(report.status, report.stderr).toBe(3);
    expect(JSON.parse(report.stdout)).toMatchObject({
      includes_data: true,
      rows: 0,
      saved_state: false,
    });
  });
  it("rejects misleading blank labels and plain exports", () => {
    const bad = release(true).replace("includes the author's data", "starts with blank data");
    expect(run(bad).status).toBe(2);
    expect(run(buildDocument(specs[0]!)).status).toBe(2);
  });
});
