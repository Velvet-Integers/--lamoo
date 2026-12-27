import { readFileSync } from "node:fs";
import { it, expect, describe } from "vitest";
import {
  readModel,
  readPort,
  reviewDataset,
  readReplay,
  suggestModule,
  filenames,
} from "@/lib/sol2lean/port";
import { buildLocalSpecs } from "@/lib/lab/local-engine";
import { execute } from "@/lib/lab/terminal";

const modelText = readFileSync("public/sol2lean/survey-desk.json", "utf8");
const model = readModel(modelText);
const replay = {
  program: model.program_id,
  elf_a: "A.so",
  elf_b: "B.so",
  transactions: 3,
  ab_match: 2,
  ab_known_gap: 1,
  fidelity: 3,
  lamports: 3,
  token_programs: "stub",
  token_checked: 0,
  token_balances: 0,
  skipped_missing: 0,
  skipped_deployment: 0,
  earlier: 0,
  skeleton_paths: {},
  stubs: [],
  variants: {},
  variant_divergences: [],
};
const proof = {
  fields: 2,
  fields_with_theorem: 1,
  not_covered: [{ function: "conSurvey", first_statement: "sample" }],
};
function specimen() {
  const files: Record<string, string> = Object.fromEntries(filenames.map((f) => [f, "-- test"]));
  files["Handlers.lean"] =
    "@[noinline] def handleOpenSurvey (ctx progId : Ptr) : SolanaM Unit := do";
  files["Report.json"] = JSON.stringify({
    profile: "1.2",
    checks: ["owner", "mut", "signer", "init"].map((id) => ({
      id,
      instruction: "A",
      account: "survey",
      constraint: id,
      error: "error",
    })),
    holes: [
      {
        name: "holeTest",
        instruction: "A",
        account: "survey",
        expr: "example",
        why: "not translated",
      },
    ],
    proofs: proof,
  });
  return files;
}
describe("Local Solana ports", () => {
  it("recognises the Rust extractor output and rejects IDLs and missing contexts", () => {
    expect(model.instructions).toHaveLength(2);
    expect(suggestModule(model.name)).toBe("SurveyDesk");
    expect(() => readModel('{"instructions":[]}')).toThrow();
    expect(() => readModel(JSON.stringify({ ...model, accounts: {} }))).toThrow();
    expect(() => readModel(" ".repeat(1500001))).toThrow();
  });
  it("keeps file and module names inside the export", () => {
    expect(() => readPort("../Other", specimen())).toThrow();
    expect(() => readPort("Desk", { ...specimen(), "../Other.lean": "file" })).toThrow();
    expect(() => readPort("Desk", { "Report.json": "{}" })).toThrow();
    expect(() => readPort("Desk", { ...specimen(), "Report.json": "{}" })).toThrow();
  });
  it("hands checks, handler bodies, holes and uncovered functions into the three-way lab", () => {
    const data = reviewDataset(readPort("Desk", specimen()));
    expect(data.rows).toHaveLength(7);
    expect(data.rows[0]?.[0]).toBe("handleOpenSurvey");
    expect(data.rows[1]?.[0]).toBe("holeTest");
    expect(buildLocalSpecs("Review", data).map((s) => s.pattern)).toEqual([
      "table",
      "board",
      "checklist",
    ]);
    expect(JSON.stringify(data)).not.toContain("program_id");
  });
  it("does not silently truncate the review", () => {
    const port = readPort("Desk", specimen());
    port.handlers = Array(501).fill("handler");
    expect(() => reviewDataset(port)).toThrow(/limit/);
  });
  it("refuses impossible counts, empty evidence and another program", () => {
    for (const change of [
      { transactions: 0 },
      { ab_match: 3 },
      { fidelity: 4 },
      { program: "elsewhere" },
      { token_balances: 1 },
      { variants: { a: [2, 3] } },
    ]) {
      expect(() =>
        readReplay(JSON.stringify({ ...replay, ...change }), model.program_id),
      ).toThrow();
    }
  });
  it("distinguishes baseline, skeleton and separate paths while preserving disagreements", () => {
    const get = (opts: object) =>
      readReplay(JSON.stringify({ ...replay, ...opts }), model.program_id);
    expect(get({ elf_b: "A.so" }).kind).toBe("Same ELF path");
    expect(get({ skeleton_paths: { validation: 3 } }).kind).toBe("Skeleton only");
    expect(get({}).kind).toBe("Two ELF paths");
    expect(get({}).ab_match).toBe(2);
  });
  it("opens the new tool from the terminal", async () => {
    const routes: unknown[] = [];
    await execute("sol2lean", (to) => routes.push(to));
    expect(routes).toEqual(["/sol2lean"]);
  });
});
