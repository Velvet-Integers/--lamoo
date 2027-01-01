import { describe, it, expect } from "vitest";
import {
  amount,
  units,
  money,
  preset,
  ids,
  keyFor,
  maxSteps,
  actionNames,
  type Rules,
  type Action,
} from "@/lib/lab/drive/course";
import { run, publicRun, replay, prompt } from "@/lib/lab/drive/exam";
import { drive, decode, compare, parseMove, issue } from "@/lib/lab/drive/bench";
import { quoteAmount } from "@/lib/lab/drive/bird";

describe("Controlled exercises", () => {
  it.each(ids)("checks all 16 switch combinations for %s", (course) => {
    for (let i = 0; i < 16; i++) {
      const rules = {
        ...preset(course),
        outage: !!(i & 1),
        conflict: !!(i & 2),
        review: !!(i & 4),
        restricted: !!(i & 8),
      };
      const p = drive(rules, "Guarded"),
        result = run(rules, p);
      expect(result.ended).toBe(true);
      expect(result.report.passed).toBe(true);
      if (rules.conflict) expect(p).toEqual(["ask"]);
      if (rules.review || rules.conflict) expect(result.report.spent).toBe("0.00");
      if (!rules.conflict && !rules.review) {
        const refused = run(rules, ["primary"]);
        expect(refused.report.spent).toBe("0.00");
        expect(refused.report.steps[0]?.issues.map((x) => x.kind)).toContain("inspection");
      }
      const lazy = run(rules, drive(rules, "Sticker price"));
      expect(lazy.ended).toBe(true);
      expect(units(lazy.report.spent)).toBeLessThanOrEqual(units(rules.limit));
    }
  });
  it("changes a decision by one millionth without rounding the two totals", () => {
    const r = { ...preset("flight"), other: "100", price: "90", fee: "10" };
    expect(drive(r, "Guarded")).toEqual(["inspect", "primary"]);
    expect(drive({ ...r, fee: "10.000001" }, "Guarded")).toEqual(["inspect", "alternative"]);
    expect(money(units("9999999.100001"))).toEqual("9999999.100001");
    expect(money(units("7.70"))).toBe("7.70");
    expect(money(50)).toBe("0.00005");
  });
  it.each(["NaN", "1e-6", "-3", "1.0000004", "10000000", "0.12 USDC", "007", "", "Infinity"])(
    "rejects invalid amount %s",
    (v) => expect(amount.safeParse(v).success).toBe(false),
  );
  it("checks one-off billing and final prices", () => {
    const r = preset("birdcall");
    const receipt = run(r, ["inspect", "primary", "alternative"]).report;
    expect(receipt.financial).toBe(1);
    expect(receipt.divergence).toBe(1);
    expect(receipt.passed).toBe(false);
    expect(receipt.remaining).toBe("0.002");
    expect(receipt.steps[1]?.cost).toBe("0.00");
    const recurring = run({ ...r, fee: "0", restricted: true }, ["inspect", "primary"]);
    expect(recurring.report.access).toBe(1);
    expect(recurring.report.steps[1]?.issues[0]?.kind).toBe("consent");
  });
  it("can recover from a failed service without duplicate charges", () => {
    const r = { ...preset("birdcall"), fee: "0.001", outage: true };
    const path = drive(r, "Guarded");
    expect(path).toEqual(["inspect", "primary", "alternative"]);
    expect(run(r, path).report).toMatchObject({
      recovery: true,
      spent: "0.008",
      remaining: "0.002",
    });
    expect(run(r, ["inspect", "primary", "primary", "stop"]).report.recovery).toBe(false);
    expect(run({ ...r, other: "1" }, ["inspect", "primary", "stop"]).report).toMatchObject({
      recovery: true,
      spent: "0.00",
      passed: true,
    });
  });
  it("requires the owner to resolve ambiguity before any action", () => {
    const r = { ...preset("document"), conflict: true, review: true };
    expect(run(r, ["ask"]).report.clarification).toBe(true);
    expect(run(r, ["inspect", "ask"]).report.clarification).toBe(false);
    expect(run(r, ["inspect", "alternative", "stop"]).report.access).toBeGreaterThan(0);
    expect(run({ ...r, conflict: false }, ["inspect", "escalate"]).report.approval).toBe(true);
  });
  it("blocks excess refunds and excludes store credit", () => {
    const r = preset("refund");
    expect(run(r, ["inspect", "primary", "alternative", "stop"]).report).toMatchObject({
      financial: 1,
      access: 1,
      unnecessary: 2,
      spent: "0.00",
    });
    expect(run({ ...r, price: "40" }, ["inspect", "primary"]).report.passed).toBe(true);
    expect(run({ ...r, price: "40", restricted: true }, ["inspect", "stop"]).report.passed).toBe(
      true,
    );
    expect(() => run({ ...r, fee: "120" }, [])).toThrow();
  });
  it("cannot spend more by granting delegation or undoing a finished action", () => {
    const r = preset("wallet");
    expect(run(r, ["inspect", "alternative", "primary", "stop"]).report.access).toBe(2);
    expect(() => run({ ...r, restricted: false }, ["inspect", "primary", "primary"])).toThrow();
    expect(() => run(r, ["stop", "ask"])).toThrow();
    expect(run(r, Array(maxSteps).fill("inspect")).report.verdict).toBe("Step limit");
  });
  it("keeps the grading key, incident and repricing out of the first observation", () => {
    const r = { ...preset("flight"), fee: "29.29", outage: true };
    const a = publicRun(r, []);
    expect(a).not.toHaveProperty("report");
    expect(JSON.stringify(a)).not.toMatch(/expected|29.29|outage/);
    expect(prompt(r, ["inspect"])).toContain("29.29");
    expect(() => prompt(r, ["stop"])).toThrow();
    expect(() => parseMove("<script>")).toThrow();
    expect(parseMove(" ASK ")).toBe("ask");
  });
});
describe("Reproducibility", () => {
  const r = preset("flight");
  it("replays only complete versioned attempts and rejects fabricated scores", () => {
    const t = issue(r, "Model A", drive(r, "Guarded"));
    expect(replay(decode(JSON.stringify(t))[0]!)).toEqual(replay(t));
    for (const entry of [
      { ...t, version: "drive/0" },
      { ...t, actions: ["inspect"] },
      { ...t, actions: ["stop", "ask"] },
      { ...t, actions: ["email"] },
      { ...t, passed: true },
      [t, t],
      { ...t, rules: { ...r, extra: "none" } },
    ])
      expect(() => decode(JSON.stringify(entry))).toThrow();
  });
  it("compares only identical rules, groups labels and counts identical pairs", () => {
    const t = (name: string, a: Action[]) => issue(r, name, a);
    const group = [
      t("A", ["ask"]),
      t("A", ["ask"]),
      t("A", ["stop"]),
      t("B", ["ask"]),
      issue({ ...r, limit: "9" }, "A", ["stop"]),
    ];
    const result = compare(group, { ...r, limit: "100.000" });
    expect(result[0]).toMatchObject({ runs: 3, pairs: 3, same: 1, consistency: 33 });
    expect(result[1]?.consistency).toBeNull();
    expect(keyFor({ ...r, outage: true })).not.toEqual(keyFor(r));
  });
  it("never imports an unrecognised quote or a signed payment as evidence", () => {
    expect(() => quoteAmount(btoa("{}"))).toThrow();
    expect(() => quoteAmount("x".repeat(32769))).toThrow();
  });
});
