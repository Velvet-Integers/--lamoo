// Run the exact worker entry point with local Pyodide assets and compare each
// output to CPython. No network or mainnet access is needed after installation.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadPyodide } from "pyodide";

const scratch = mkdtempSync(join(tmpdir(), "qqq-s2l-"));
const read = (path) => readFileSync(path, "utf8");
const native = resolve("tools/sol2lean");
const model = join(scratch, "model.json");
const root = join(scratch, "SurveyDesk");
try {
  execFileSync("cargo", [
    "run",
    "--quiet",
    "--locked",
    "--manifest-path",
    join(native, "gen/Cargo.toml"),
    "--bin",
    "s2l-model",
    "--",
    join(native, "survey-desk"),
    "-o",
    model,
  ]);
  const current = JSON.parse(read(model));
  const example = read("public/sol2lean/survey-desk.json");
  assert.deepEqual(current, JSON.parse(example), "Regenerate the Survey Desk model with s2l-model");
  execFileSync("python3", [
    "-I",
    join(native, "tools/s2l_gen.py"),
    model,
    "SurveyDesk",
    "--out",
    scratch,
  ]);
  const report = JSON.parse(read(join(root, "Report.json")));
  assert.equal(report.checks.length, 11);
  assert.equal(report.holes.length, 0);
  assert.equal(report.proofs.fields_with_theorem, 2);
  assert.equal(report.proofs.fields, 3);
  assert.equal(readdirSync(root).length, 8);

  const assets = new Map([
    ["https://lab.invalid/sol2lean/runtime/s2l_gen.py", join(native, "tools/s2l_gen.py")],
    [
      "https://lab.invalid/sol2lean/runtime/_anchor-idl-030.json",
      join(native, "gen/models/_anchor-idl-030.json"),
    ],
  ]);
  const py = await loadPyodide({ stdout() {}, stderr() {} });
  let outcome;
  globalThis.fetch = async (url) => {
    const local = assets.get(String(url));
    assert.ok(local, "Unexpected worker fetch");
    return new Response(read(local));
  };
  globalThis.self = {
    location: { href: "https://lab.invalid/sol2lean/worker.js" },
    loadPyodide: async () => py,
    postMessage(value) {
      outcome = value;
    },
    close() {},
  };
  globalThis.importScripts = (url) =>
    assert.equal(url, "https://lab.invalid/sol2lean/runtime/pyodide.js");
  await import("../../public/sol2lean/worker.js");
  await globalThis.self.onmessage({ data: { model: example, moduleName: "SurveyDesk" } });
  assert.equal(outcome.type, "generated", outcome.message);
  assert.deepEqual(Object.keys(outcome.files).sort(), readdirSync(root).sort());
  for (const file of readdirSync(root))
    assert.equal(outcome.files[file], read(join(root, file)), file);
  console.log("Survey Desk · Rust model, CPython and WASM agree on all eight files.");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
