import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { it, expect } from "vitest";
import { decodeRun } from "@/lib/lab/experiments";
import { startRun } from "@/lib/lab/engine";
import { getLab, createProject } from "@/lib/lab/store";
import { datasetFromCsv } from "@/lib/lab/csv";
import { bindRows } from "@/lib/lab/normalize";
import { adopt, decision, moveFirst, startObservation, cueReport } from "@/lib/lab/studio";
import { buildDocument } from "@/lib/lab/sandbox";

const read = () =>
  JSON.parse(
    readFileSync(process.env["EXPERIMENT_BUNDLE"] ?? "public/experiments/latest.json", "utf8"),
  );
it("checks all five recorded comparisons and the historical receipt against the digest list", () => {
  const r = decodeRun(read());
  expect(r.observations.map((o) => o.verdict.divergence_count)).toEqual([0, 0, 0, 4, 6]);
  expect(r.observations.map((o) => o.steps.compared)).toEqual([5, 1, 1, 4, 6]);
  for (const [name, bytes] of Object.entries(r.bundle.files)) {
    expect(r.bundle.report).toContain(
      "sha256 " + name + " == " + createHash("sha256").update(bytes).digest("hex"),
    );
  }
  expect(r.history.currentStateFallback).toBe(false);
  expect(r.history.verification.status).toBe("PASS");
});
it("rejects missing claims, current state and incomplete or contradictory results", () => {
  const data = read();
  delete data.files["case-2.json"];
  expect(() => decodeRun(data)).toThrow();
  const raw = read();
  raw.report = raw.report.replace("case-0.json", "case-1.json");
  expect(() => decodeRun(raw)).toThrow();
  for (const field of ["compared", "passed", "currentStateFallback"]) {
    const d = read();
    const name = field === "currentStateFallback" ? "history.json" : "case-0.json";
    const r = JSON.parse(d.files[name]);
    if (field === "compared") r.steps.compared = 0;
    else if (field === "passed") r.verdict.passed = false;
    else r.currentStateFallback = true;
    d.files[name] = JSON.stringify(r);
    expect(() => decodeRun(d)).toThrow();
  }
});
it("preserves source rows and the old revision when choosing a tuned copy", async () => {
  const dataset = datasetFromCsv("gallery.csv", readFileSync("docs/gallery-inventory.csv", "utf8"));
  const p = createProject({ task: "Order the actual film by size", dataset });
  expect(await startRun(p.id, { kind: "local" })).toBe(true);
  const project = getLab().projects[p.id]!;
  const base = project.revisions[0]!;
  const drafts = [...base.specs];
  const s = drafts[0]!;
  const key = s.fields[2]!.key;
  drafts[0] = { ...moveFirst(s, key), title: "Frame inventory" };
  const d = decision(drafts, 0, base);
  expect(d.finalized).toBe("A");
  expect(d.prune).toEqual(["B", "C"]);
  expect(d.overridesFromDefault["title"]?.to).toBe("Frame inventory");
  const next = adopt(project, base, drafts, 0);
  expect(next.winner?.revisionId).toBe(next.currentRevision);
  expect(next.revisions[0]).toEqual(base);
  const rendered = bindRows(next.revisions.at(-1)!.specs[0]!, dataset);
  expect(rendered.rows.map((r) => r[0])).toEqual(dataset.rows.map((r) => r[2]));
  expect(buildDocument(rendered)).not.toMatch(/deadClicks|rageClicks|VariantKit/);
  expect(() => adopt(next, base, drafts, 0)).toThrow();
  expect(() => adopt({ ...project, paused: true }, base, drafts, 0)).toThrow();
  const metrics = startObservation(base.id, p.task, "A", rendered);
  expect(metrics.clicks).toEqual(0);
  expect(JSON.stringify(metrics)).not.toContain(dataset.rows[0]![0]);
  expect(cueReport.safeParse(d).success).toEqual(false);
});
