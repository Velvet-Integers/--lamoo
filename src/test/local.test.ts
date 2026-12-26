import { statSync, readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { FRAMES } from "@/lib/lab/gallery";
import { datasetFromCsv } from "@/lib/lab/csv";
import { startRun } from "@/lib/lab/engine";
import { bindRows } from "@/lib/lab/normalize";
import { createProject, getLab } from "@/lib/lab/store";
import { budgetOf } from "@/lib/lab/types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("opens in guest mode when optional integrations are unset", async () => {
  for (const key of [
    "VITE_LAB_AI",
    "VITE_LAB_OAUTH",
    "VITE_SUPABASE_URL",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
  ]) {
    vi.stubEnv(key, "");
  }
  const mode = await import("@/lib/lab/features");
  expect([mode.firstRun, mode.cloudEnabled, mode.hostedOAuth]).toEqual(["local", false, false]);
});

it("runs the README exercise against the five actual gallery files without an AI call", async () => {
  const dataset = datasetFromCsv(
    "gallery-inventory.csv",
    readFileSync("docs/gallery-inventory.csv", "utf8"),
  );
  expect(dataset.rows).toEqual(
    FRAMES.map((frame) => [
      frame.src.split("/").at(-1),
      frame.role,
      String(statSync("public" + frame.src).size),
    ]),
  );
  const fetch = vi.fn(() => {
    throw new Error("Unexpected network request");
  });
  vi.stubGlobal("fetch", fetch);
  const project = createProject({ task: "Find the largest photograph", dataset });
  expect(await startRun(project.id, { kind: "local" })).toBe(true);
  const saved = getLab().projects[project.id]!;
  const specs = saved.revisions[0]!.specs;
  expect(specs.map((s) => s.pattern)).toEqual(["table", "finder", "matrix"]);
  const rows = bindRows(specs[0]!, saved.dataset).rows;
  expect(rows).toHaveLength(5);
  expect(rows.reduce((sum, row) => sum + Number(row[2]), 0)).toBe(1058422);
  expect(fetch).not.toHaveBeenCalled();
  expect(budgetOf(saved).used).toBe(0);
});
