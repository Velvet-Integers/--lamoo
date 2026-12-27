import { webcrypto } from "node:crypto";
import { vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { bindReceipt, parseReceipt, serum, survey } from "@/lib/lab/native";
import type { Port } from "@/lib/sol2lean/port";

const source = () => JSON.parse(readFileSync("public/sol2lean/native.json", "utf8"));
describe("Native receipts", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("distinguishes proof coverage, local agreement and fidelity", async () => {
    const r = await bindReceipt(source());
    expect(r.proof?.program).toBe(survey);
    expect(r.serum?.program).toBe(serum);
    expect(r.proof?.checked).toBe(2);
    expect(r.serum?.checked).toBe(9);
    expect(r.replay?.status).toBe("limited");
    expect(r.replay?.comparison?.ab_match).toBe(r.replay?.baseline.transactions);
    expect(r.replay?.baseline.fidelity).toBeLessThan(r.replay!.signatures);
  });
  it("prevents inflated matches, self-comparison and cross-program attachment", () => {
    const r = source();
    r.replay.comparison.ab_match++;
    expect(() => parseReceipt(r)).toThrow();
    const a = source();
    a.replay.candidateHash = a.replay.originalHash;
    expect(() => parseReceipt(a)).toThrow();
    const b = source();
    b.replay.program = survey;
    expect(() => parseReceipt(b)).toThrow();
    const c = source();
    c.replay.status = "matched";
    expect(() => parseReceipt(c)).toThrow();
  });
  it("rejects unexpected axioms, duplicate theorem names and mixed revisions", () => {
    const r = source();
    r.proof.theorems[0].axioms.push("sorryAx");
    expect(() => parseReceipt(r)).toThrow();
    const a = source();
    a.serum.theorems[1] = a.serum.theorems[0];
    expect(() => parseReceipt(a)).toThrow();
    const b = source();
    b.revision = "outdated";
    expect(() => parseReceipt(b)).toThrow();
  });
  it("rejects an unrelated source even when its module and program match", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const port = { name: "SurveyDesk", files: { "Types.lean": "different" } } as unknown as Port;
    await expect(bindReceipt(source(), survey, port)).rejects.toThrow("Types.lean differs");
  });
  it("can load an isolated replay only for its own program", async () => {
    const r = source();
    delete r.proof;
    delete r.serum;
    await expect(bindReceipt(r, serum, {} as Port)).resolves.toMatchObject({
      replay: { program: serum },
    });
    await expect(bindReceipt(r, survey, {} as Port)).rejects.toThrow();
    await expect(bindReceipt(r)).rejects.toThrow();
  });
});
