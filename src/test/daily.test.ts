import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  CASES,
  caseById,
  tokenSim,
  type CaseDef,
  type Data,
  type Params,
} from "@/lib/lab/daily/cases";
import {
  EPOCH,
  aiPrompt,
  caseForDay,
  caseSearch,
  checkParams,
  checkProposal,
  dailyInputs,
  decodeVariation,
  encodeVariation,
  grade,
  leanHref,
  leanTheorem,
  linkFor,
  nativeRecord,
  parseDay,
  parseLetter,
  proposalTemplate,
  receiptText,
  recordKey,
  resolve,
  stake,
  shiftDay,
  utcDay,
} from "@/lib/lab/daily/engine";
import {
  EMPTY_BOOK,
  markSeen,
  parseBook,
  recordFirst,
  setAi,
  summary,
} from "@/lib/lab/daily/records";

const native = nativeRecord(JSON.parse(readFileSync("public/sol2lean/native.json", "utf8")));
const data: Data = native ? { native } : {};
const get = (id: string) => {
  const c = caseById(id);
  if (!c) throw new Error(id);
  return c;
};
const answer = (c: CaseDef, over: Params = {}) => c.run({ ...c.defaults, ...over }, data).answer;

describe("daily rotation", () => {
  it("provides a distinct reproducible puzzle on all 365 days of the first year", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 365; i++) {
      const date = utcDay(Date.UTC(2027, 0, i + 1));
      const { def, params } = dailyInputs(date);
      expect(checkParams(def, params)).toBeNull();
      expect(resolve({ date }, EPOCH).params).toEqual(params);
      expect(def.run(params, data).steps.length).toBeGreaterThan(0);
      seen.add(recordKey(def, params));
    }
    expect(seen.size).toBe(365);
  });
  it("starts with Cancellation confirmed on 2027-01-01 UTC and moves one case per UTC day", () => {
    expect(caseForDay(EPOCH).id).toBe("cancellation");
    expect(caseForDay("2027-01-02").id).toBe(CASES[1]!.id);
    expect(caseForDay(utcDay(Date.UTC(2027, 0, 1 + CASES.length))).id).toBe("cancellation");
    expect(utcDay(Date.UTC(2027, 0, 1, 23, 59, 59))).toBe("2027-01-01");
    expect(utcDay(Date.UTC(2027, 0, 2, 0, 0, 0))).toBe("2027-01-02");
  });
  it("has at least seven distinct cases with sources and valid defaults", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(7);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    for (const c of CASES) {
      expect(checkParams(c, c.defaults)).toBeNull();
      expect(c.sources.length).toBeGreaterThan(0);
      expect(c.options(c.defaults).map((o) => o.id)).toEqual(["a", "b", "c"]);
    }
  });
  it("accepts only real days inside the range", () => {
    expect(parseDay("2027-02-28")).toBe("2027-02-28");
    for (const bad of [
      "2027-02-30",
      "2026-12-31",
      "2027-1-1",
      "tomorrow",
      "2100-01-01",
      20270101,
      undefined,
    ])
      expect(parseDay(bad)).toBeNull();
  });
});

describe("case rules", () => {
  it("cancellation: the label alone is ambiguous, and the mode or the amounts change the result", () => {
    const c = get("cancellation");
    expect(c.question(c.defaults)).toBe("Can the merchant collect 8 more USDC during this period?");
    expect(answer(c)).toBe("c");
    expect(answer(c, { mode: "standard" })).toBe("a");
    expect(answer(c, { mode: "immediate" })).toBe("b");
    expect(answer(c, { mode: "label", ask: 9 })).toBe("b");
    expect(answer(c, { mode: "standard", collected: 13 })).toBe("b");
    expect(checkParams(c, { ...c.defaults, collected: 21 })).not.toBeNull();
  });
  it("spending limit: a fixed period resets at midnight, a rolling window does not", () => {
    const c = get("reset-window");
    expect(answer(c)).toBe("a");
    expect(answer(c, { policy: "rolling" })).toBe("b");
    expect(answer(c, { policy: "rolling", gap: 24 })).toBe("a");
    expect(answer(c, { policy: "fixed", hour: 10 })).toBe("b");
  });
  it("token delegate: a new approval replaces the old one, revoke clears it", () => {
    const c = get("delegate-replace");
    expect(answer(c)).toBe("b");
    expect(answer(c, { action: "none" })).toBe("a");
    expect(answer(c, { action: "revoke" })).toBe("b");
    expect(answer(c, { action: "approvea", second: 30 })).toBe("b");
    expect(answer(c, { action: "approvea", second: 60 })).toBe("a");
    expect(answer(c, { action: "none", balance: 40 })).toBe("b");
    const sim = tokenSim(100, [
      { op: "approve", who: "A", amount: 10 },
      { op: "transfer", who: "A", amount: 10 },
      { op: "transfer", who: "A", amount: 1 },
    ]);
    expect(sim.map((s) => s.ok)).toEqual([true, true, false]);
    expect(sim[1]!.state).toEqual({ balance: 90, delegate: null, delegated: 0 });
  });
  it("token allowance: shrinks with use and is set again by a new approval", () => {
    const c = get("delegate-allowance");
    expect(answer(c)).toBe("b");
    expect(answer(c, { move2: 20 })).toBe("a");
    expect(answer(c, { again: "yes" })).toBe("a");
  });
  it("Lean subtraction: truncated on Nat, ordinary on Int", () => {
    const c = get("lean-sub");
    expect(c.run(c.defaults, {}).verdict).toBe("0");
    expect(answer(c)).toBe("b");
    expect(answer(c, { t: "int" })).toBe("a");
    expect(c.run({ t: "int", a: 3, b: 5 }, {}).verdict).toBe("-2");
    expect(answer(c, { a: 9 })).toBe("a");
    expect(checkParams(c, { t: "nat", a: 4, b: 4 })).not.toBeNull();
  });
  it("Lean division: by zero gives 0, otherwise floor", () => {
    const c = get("lean-div");
    expect(answer(c)).toBe("a");
    expect(answer(c, { claim: 7 })).toBe("b");
    expect(answer(c, { d: 2, claim: 3 })).toBe("a");
    expect(answer(c, { d: 2, claim: 4 })).toBe("b");
  });
  it("token decimals: all three answers are reachable", () => {
    const c = get("token-decimals");
    expect(answer(c)).toBe("b");
    expect(answer(c, { decimals: "0" })).toBe("a");
    expect(answer(c, { decimals: "unknown" })).toBe("c");
    expect(c.run(c.defaults, {}).steps.at(-1)!.value).toContain("0.00002");
  });
  it("checks the entire AI request cost, including local mode and an exact fit", () => {
    const c = get("agent-budget");
    expect(answer(c)).toBe("b");
    expect(answer(c, { cap: 6 })).toBe("a");
    expect(answer(c, { run: "single" })).toBe("a");
    expect(answer(c, { run: "local", cap: 0 })).toBe("a");
    expect(answer(c, { run: "single", cap: 0 })).toBe("b");
  });
  it("reads the comparison, never the original-vs-original baseline", () => {
    const { replay } = JSON.parse(readFileSync("public/sol2lean/native.json", "utf8"));
    expect(nativeRecord({ replay: { ...replay, comparison: undefined } })).toBeNull();
    expect(nativeRecord({ replay: { ...replay, baseline: undefined } })).toEqual(native);
    expect(nativeRecord({ replay: { ...replay, candidateHash: replay.originalHash } })).toBeNull();
  });
  it("pinned record: answers come from the real native.json counts", () => {
    expect(native).not.toBeNull();
    const c = get("native-history");
    const r = native!;
    for (const [metric, count] of [
      ["fidelity", r.fidelity],
      ["lamports", r.lamports],
      ["agree", r.ab_match],
    ] as const) {
      const out = c.run({ metric }, data);
      expect(out.answer).toBe(count === r.transactions ? "a" : "b");
      expect(out.steps.some((s) => s.value === count.toLocaleString("en-US"))).toBe(true);
    }
    expect(() => c.run(c.defaults, {})).toThrow();
    expect(nativeRecord({ replay: { baseline: { transactions: 1 } } })).toBeNull();
    expect(nativeRecord(null)).toBeNull();
    // The question context never shows the count being asked about.
    const shown = JSON.stringify(c.context(c.defaults, data));
    expect(shown).not.toContain(r.fidelity.toLocaleString("en-US"));
  });
  it("every case computes a trace and has a variation that changes the answer", () => {
    const flips: Record<string, Params> = {
      cancellation: { mode: "standard" },
      "lean-sub": { t: "int" },
      "delegate-replace": { action: "none" },
      "reset-window": { policy: "rolling" },
      "native-history": { metric: "agree" },
      "lean-div": { claim: 1 },
      "delegate-allowance": { again: "yes" },
      "token-decimals": { decimals: "0" },
      "agent-budget": { cap: 6 },
    };
    for (const c of CASES) {
      const base = c.run(c.defaults, data);
      expect(base.steps.length).toBeGreaterThan(2);
      const flip = flips[c.id];
      expect(flip, c.id).toBeDefined();
      const p = { ...c.defaults, ...flip };
      expect(checkParams(c, p)).toBeNull();
      expect(c.run(p, data).answer).not.toBe(base.answer);
    }
  });
});

describe("calendar navigation", () => {
  it("moves UTC days over calendar boundaries without losing the date", () => {
    expect(shiftDay("2027-01-31", 1)).toBe("2027-02-01");
    expect(shiftDay("2027-03-01", -1)).toBe("2027-02-28");
    expect(shiftDay("2028-02-28", 1)).toBe("2028-02-29");
    expect(shiftDay("2027-12-31", 1)).toBe("2028-01-01");
  });
});

describe("links and validation", () => {
  it("round-trips a variation and never carries an answer", () => {
    const c = get("cancellation");
    const p = { mode: "standard", cap: 50, collected: 10, ask: 40 };
    const v = encodeVariation(c, p);
    expect(decodeVariation(c, v)).toEqual({ params: p });
    const url = linkFor("https://lamoo.app", caseSearch(c, p));
    expect(url).toBe(
      "https://lamoo.app/daily?case=cancellation&v=mode.standard_cap.50_collected.10_ask.40",
    );
    const back = new URL(url).searchParams;
    const r = resolve({ case: back.get("case")!, v: back.get("v")! }, EPOCH);
    expect(r.def.id).toBe("cancellation");
    expect(r.params).toEqual(p);
    expect(r.notices).toEqual([]);
    expect(url).not.toMatch(/answer|guess|yes|no\b/i);
    expect(linkFor("https://lamoo.app", caseSearch(c, c.defaults))).toBe(
      "https://lamoo.app/daily?case=cancellation",
    );
    expect(linkFor("https://lamoo.app", { date: "2027-01-03" })).toBe(
      "https://lamoo.app/daily?date=2027-01-03",
    );
  });
  it("rejects bad variations as a whole and falls back with a notice", () => {
    const c = get("cancellation");
    for (const bad of [
      "",
      "cap.20",
      "mode.label_cap.20_collected.12_ask.8_x.1",
      "mode.evil_cap.20_collected.12_ask.8",
      "mode.label_cap.-5_collected.12_ask.8",
      "mode.label_cap.20_collected.99_ask.8",
      "mode.label_cap.2e3_collected.12_ask.8",
      "mode.label_cap.20_cap.20_collected.12_ask.8",
      "<script>",
      "a".repeat(300),
    ])
      expect("error" in decodeVariation(c, bad), bad).toBe(true);
    const r = resolve({ case: "cancellation", v: "cap.99999" }, EPOCH);
    expect(r.params).toEqual(c.defaults);
    expect(r.notices).toHaveLength(1);
  });
  it("resolves today, a date, a case and invalid input", () => {
    expect(resolve({}, "2027-01-02")).toMatchObject({
      mode: "today",
      day: "2027-01-02",
      notices: [],
    });
    expect(resolve({}, "2027-01-02").def.id).toBe(CASES[1]!.id);
    expect(resolve({ date: "2027-01-01" }, "2027-01-05")).toMatchObject({
      mode: "date",
      day: "2027-01-01",
    });
    expect(resolve({ date: "2027-01-01" }, "2027-01-05").def.id).toBe("cancellation");
    const bad = resolve({ date: "nope", case: "__proto__" }, "2027-01-03");
    expect(bad.mode).toBe("today");
    expect(bad.def.id).toBe(CASES[2]!.id);
    expect(bad.notices).toHaveLength(2);
    expect(resolve({ case: "lean-div" }, EPOCH)).toMatchObject({ mode: "case", day: null });
  });
});

describe("scoring and the local record", () => {
  it("stakes the stated confidence", () => {
    expect(stake(true, 3)).toBe(3);
    expect(stake(false, 3)).toBe(-3);
    expect(stake(false, 0)).toBe(0);
    const out = get("cancellation").run(get("cancellation").defaults, {});
    expect(grade(out, "c", 2)).toEqual({ correct: true, stake: 2 });
    expect(grade(out, "a", 1)).toEqual({ correct: false, stake: -1 });
  });
  it("counts a first attempt once and never after a replay or a reveal", () => {
    const c = get("cancellation");
    const key = recordKey(c, c.defaults);
    const at = "2027-01-01T10:00:00.000Z";
    const one = recordFirst(EMPTY_BOOK, key, { choice: "a", confidence: 3, correct: false, at });
    expect(one.counted).toBe(true);
    const two = recordFirst(one.book, key, { choice: "c", confidence: 3, correct: true, at });
    expect(two.counted).toBe(false);
    expect(two.book).toBe(one.book);
    const otherKey = recordKey(c, { ...c.defaults, mode: "standard" });
    const seen = markSeen(one.book, otherKey);
    expect(
      recordFirst(seen, otherKey, { choice: "a", confidence: 1, correct: true, at }).counted,
    ).toBe(false);
    expect(markSeen(seen, key)).toBe(seen);
    expect(summary(seen)).toMatchObject({ played: 1, right: 0, stake: -3 });
    const ai = setAi(seen, key, { letter: "c", name: "some model" });
    expect(ai.entries[key]?.first?.choice).toBe("a");
    expect(setAi(ai, key, null).entries[key]?.ai).toBeUndefined();
    expect(parseBook(JSON.stringify(ai))).toEqual(ai);
  });
  it("treats damaged or foreign stored data as an empty record", () => {
    for (const raw of [
      null,
      "",
      "{",
      "[]",
      '{"v":2,"entries":{}}',
      '{"v":1,"entries":{"x":{"first":{"choice":"z"}}}}',
    ])
      expect(parseBook(raw)).toEqual(EMPTY_BOOK);
  });
});

describe("text that leaves the page", () => {
  it("the AI prompt has the question and lettered options but no answer or explanation", () => {
    const c = get("cancellation");
    const text = aiPrompt(c, c.defaults, {});
    expect(text).toContain("Can the merchant collect 8 more USDC during this period?");
    expect(text).toContain("A. Yes\nB. No\nC. Can't tell");
    expect(text).not.toContain(c.run(c.defaults, {}).why);
    expect(text).not.toMatch(/result|co-signed immediate|collectible/i);
  });
  it("reads a single letter only", () => {
    expect(parseLetter(" b ")).toBe("b");
    expect(parseLetter("(C)")).toBe("c");
    expect(parseLetter("A.")).toBe("a");
    for (const bad of ["", "d", "ab", "yes", "A because"]) expect(parseLetter(bad)).toBeNull();
  });
  it("the receipt lists inputs, trace, result, evidence and sources", () => {
    const c = get("cancellation");
    const outcome = c.run(c.defaults, {});
    const text = receiptText({
      def: c,
      params: c.defaults,
      data: {},
      outcome,
      day: EPOCH,
      link: "https://lamoo.app/daily?case=cancellation",
      at: "2027-01-01T00:00:00.000Z",
    });
    for (const s of outcome.steps) expect(text).toContain(`${s.label}: ${s.value}`);
    expect(text).toContain("RESULT: C. Can't tell");
    expect(text).toContain("EVIDENCE: Simulated here");
    expect(text).toContain(
      "https://solana.com/developers/docs/payments/subscriptions/subscription-plan",
    );
    expect(text).toContain("https://www.helius.dev/blog/solana-subscriptions-recurring-payments");
  });
  it("a proposal needs a real https source and stays a plain template", () => {
    const ok = {
      title: "Rent exemption",
      question: "Is this account closed next epoch?",
      expected: "No",
      rule: "Accounts above the minimum balance are exempt.",
      source: "https://solana.com/docs",
    };
    expect(checkProposal(ok)).toBeNull();
    expect(checkProposal({ ...ok, source: "http://solana.com" })).not.toBeNull();
    expect(checkProposal({ ...ok, source: "https://user:pw@solana.com" })).not.toBeNull();
    expect(checkProposal({ ...ok, source: "javascript:alert(1)" })).not.toBeNull();
    const text = proposalTemplate(ok, "https://github.com/Velvet-Integers/--lamoo");
    expect(text).toContain("Status: unreviewed");
    expect(text).toContain("src/lib/lab/daily/cases.ts");
  });
});

describe("Lean checker links", () => {
  const sandbox: { leanPuzzle?: (q: URLSearchParams) => string | null } = {};
  vm.runInNewContext(readFileSync("public/lean-check/puzzles.js", "utf8"), sandbox);
  const build = (href: string) =>
    sandbox.leanPuzzle!(new URL(href, "https://lamoo.app").searchParams);
  it("the checker page builds the same theorem the case shows, from numbers only", () => {
    const sub = get("lean-sub");
    const div = get("lean-div");
    const tries: [CaseDef, Params][] = [
      [sub, sub.defaults],
      [sub, { t: "int", a: 3, b: 5 }],
      [sub, { t: "nat", a: 999, b: 0 }],
      [div, div.defaults],
      [div, { n: 7, d: 2, claim: 3 }],
      [div, { n: 7, d: 2, claim: 4 }],
    ];
    for (const [c, p] of tries) {
      const href = leanHref(c, p)!;
      expect(href.startsWith("/lean-check/index.html?puzzle=")).toBe(true);
      expect(build(href)).toBe(leanTheorem(c, p));
    }
    expect(leanTheorem(sub, sub.defaults)).toBe(
      "theorem dailySub :\n    (3 : Nat) - 5 = 0 := by\n  decide",
    );
    expect(leanTheorem(sub, { t: "int", a: 3, b: 5 })).toContain("(3 : Int) - 5 = -2");
    expect(leanHref(get("cancellation"), get("cancellation").defaults)).toBeNull();
  });
  it("ignores anything that is not an allowlisted puzzle with bounded numbers", () => {
    for (const q of [
      "",
      "?puzzle=evil",
      "?puzzle=sub&t=nat&a=3&b=3",
      "?puzzle=sub&t=Real&a=3&b=5",
      "?puzzle=sub&t=nat&a=3;sorry&b=5",
      "?puzzle=sub&t=nat&a=1000&b=5",
      "?puzzle=div&n=7&d=100&claim=0",
      "?puzzle=div&n=7&d=0",
      "?code=theorem%20x",
      "?puzzle=sub&t=nat&a=-3&b=5",
    ])
      expect(build("/lean-check/index.html" + q), q).toBeNull();
  });
});
