import { it, expect, describe } from "vitest";
import { base64 } from "@scure/base";
import { getPoolConfigDecoder } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { readFileSync } from "node:fs";
import {
  profiles,
  inspect,
  digest,
  defaultLimits,
  certificate,
  decodeRecord,
  encodeDraft,
  counterexample,
  sourceFor,
  travel,
  units,
  metadataURI,
} from "./policy";
import { crash } from "./stress";
import deployment from "./deployment.json";
import fixture from "../../../../tools/launch/devnet.json";
const bytes = (i: number) => base64.decode(fixture.accounts[i]!.data);
const passport = (i: number) => decodeRecord(fixture.accounts[i]!.address, bytes(i));
const source = readFileSync("public/launch/Policy.lean", "utf8");
describe("Lean policy and finalized devnet receipts", () => {
  it("reproduces all 324 case numbers and masks independently", () => {
    let count = 0,
      valid = 0;
    for (const profile of [0, 1, 2])
      for (const s of [0, 1, 2])
        for (const f of [0, 1, 2])
          for (const l of [0, 1, 2])
            for (const d of [0, 1, 2, 3]) {
              const r = inspect({ profile, limits: [s, f, l, d] });
              expect(r.slot).toBe(count++);
              if (!r.mask) valid++;
              expect(r.mask).toBe(certificate.table[r.slot]);
            }
    expect([count, valid]).toEqual([324, 51]);
  });
  it.each([0, 1, 2])("binds a real profile and released passport to the source: %i", (i) => {
    const p = passport(i + 3);
    expect(fixture.accounts[i + 3]!.owner).toBe(deployment.program);
    expect(p.phase).toBe(3);
    expect(p.limits).toEqual(defaultLimits(i));
    expect(p.mask).toBe(0);
    expect(p.closed).toBeGreaterThanOrEqual(p.until);
    expect(digest(bytes(i))).toBe(profiles[i]!.hash);
    expect(sourceFor(p, source)).toContain("= 0 := by decide");
    expect(metadataURI(p.id)).toMatch(/^https:\/\/lamoo\.app\/api\/launch-meta\?id=[0-9a-f]{64}$/);
  });
  it.each([0, 1, 2])(
    "replays reorder, liquidity removal and delayed migration on curve %i",
    (i) => {
      const c = getPoolConfigDecoder().decode(bytes(i));
      const r = crash(c, i, 365);
      expect(r.runs).toBe(512);
      expect(r.drawdown.loss).toBeGreaterThan(0);
      expect(r.drawdown.loss).toBeLessThan(100);
      expect(r.outage.blocked).toBeGreaterThan(0);
      expect(r.ahead.path[1]).toContain("sell all →");
      expect(r.behind.path[2]).toContain("sell all (closed)");
      expect(r.ahead.blocked).toBe(0);
      expect(r.behind.blocked).toBe(1);
      expect(r.retained).toBe(profiles[i]!.permanent);
    },
  );
  it("reproduces the settled bounty and rejects a satisfied rule", () => {
    const p = passport(6);
    expect(p.phase).toBe(2);
    expect(p.winner).not.toBe(p.owner);
    expect(counterexample(p, 2)).toMatchObject({ observed: 50, required: 100 });
    expect(() => counterexample(p, 1)).toThrow();
    expect(sourceFor(p, source)).toContain("= 4 := by decide");
    expect(passport(7).phase).toBe(4);
  });
  it("fails closed on changed source, claims, evidence and policy", () => {
    expect(() => sourceFor(passport(3), source + " ")).toThrow();
    for (const i of [0, 8, 10, 14, 192, 223]) {
      const b = bytes(3);
      b[i] = b[i]! ^ 1;
      expect(() => decodeRecord("", b)).toThrow();
    }
    expect(() => decodeRecord("", bytes(3).slice(1))).toThrow();
  });
  it("matches vesting boundaries and caps after the last period", () => {
    const day = (n: number) => travel(1, 86400 * n).free;
    expect([day(0), day(30), day(35), day(36), day(90), day(365)]).toEqual([0, 0, 0, 2.5, 25, 25]);
    expect(travel(0, 31536000).free).toBe(0);
    expect(travel(2, 0).free).toBe(50);
  });
  it("uses exact input units, bounds time and rejects overlong metadata", () => {
    expect(units("0.000000001", 9)).toBe(1n);
    for (const s of ["1.0000001", "-1", "0", "0x01", "1e2"]) expect(() => units(s, 6)).toThrow();
    const { profile, limits, name, symbol, bounty, seconds } = passport(3),
      d = { profile, limits, name, symbol, bounty, seconds };
    expect(encodeDraft(d).length).toBe(20 + name.length + symbol.length);
    for (const delta of [
      { seconds: 59 },
      { bounty: 1000000001 },
      { name: "A".repeat(33) },
      { symbol: "BAD$" },
    ])
      expect(() => encodeDraft({ ...d, ...delta })).toThrow();
  });
});
