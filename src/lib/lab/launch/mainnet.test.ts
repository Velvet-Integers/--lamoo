import { it, expect, describe } from "vitest";
import { readFileSync } from "node:fs";
import { base64, hex } from "@scure/base";
import {
  assertNetwork,
  networks,
  plan,
  requestedNetwork,
  development,
  production,
  registered,
  passportUrl,
  explorer,
  metadataURI,
} from "./chain";
import { checkArtifact, elf, steps } from "./install";
import { validateCurve, marketApi } from "./net";
import { defaultLimits, sourceFor, inspect, decodeRecord, DBC, digest } from "./policy";
import { crash } from "./stress";
import curves from "../../../../tools/launch/mainnet/curves.json";
import devnet from "../../../../tools/launch/devnet.json";

describe("Mainnet release boundaries", () => {
  it("keeps legacy links on devnet and rejects ambiguous selectors", () => {
    expect(requestedNetwork("?passport=anything")).toBe("devnet");
    expect(requestedNetwork("?network=mainnet")).toBe("mainnet");
    expect(() => requestedNetwork("?network=devnet&network=mainnet")).toThrow();
    expect(() => requestedNetwork("?network=testnet")).toThrow();
    expect(() => assertNetwork("mainnet", networks.devnet.genesis)).toThrow();
    expect(() => assertNetwork("devnet", networks.mainnet.genesis)).toThrow();
    expect(plan.genesis).toBe(networks.mainnet.genesis);
  });
  it("isolates mainnet evidence, addresses and metadata", () => {
    const id = devnet.accounts[3]!.address;
    expect(passportUrl("mainnet", id)).toBe("/launch?network=mainnet&passport=" + id);
    expect(passportUrl("devnet", id)).toBe("/launch?passport=" + id);
    expect(metadataURI(id, "mainnet")).toContain("?network=mainnet&id=");
    expect(explorer("mainnet", id)).not.toContain("devnet");
    expect(explorer("devnet", id)).toContain("cluster=devnet");
    expect(() => decodeRecord(id, base64.decode(devnet.accounts[3]!.data), production)).toThrow();
  });
  it("checks the guard bytes, directory and operator-derived deployment addresses", async () => {
    await checkArtifact();
    expect(steps).toBe(14);
    expect(elf.slice(1, 4)).toEqual(Uint8Array.of(69, 76, 70));
    expect(digest(elf)).toEqual(production.deployment.hash);
    expect(hex.encode(elf)).toContain(production.certificate.root);
    for (const p of plan.profiles) expect(hex.encode(elf)).toContain(p.hash);
    expect(() => registered(new Uint8Array(128))).toThrow();
    expect(() => registered(hex.decode(production.certificate.root))).toThrow();
    await expect(marketApi(production).verified(0)).rejects.toThrow(/pending/);
  });
  it("binds the same 324 verdicts to different policy roots", () => {
    expect(production.certificate.root).not.toBe(development.certificate.root);
    expect(production.certificate.table).toEqual(development.certificate.table);
    let slot = 0;
    for (const profile of [0, 1, 2])
      for (const a of [0, 1, 2])
        for (const b of [0, 1, 2])
          for (const c of [0, 1, 2])
            for (const d of [0, 1, 2, 3]) {
              const decision = inspect({ profile, limits: [a, b, c, d] }, production);
              expect(decision.slot).toBe(slot);
              expect(decision.mask).toBe(production.certificate.table[slot++]);
            }
    expect(slot).toBe(324);
    const previous = structuredClone(production);
    previous.profiles[0]!.threshold = 1;
    expect(() => inspect({ profile: 0, limits: defaultLimits(0) }, previous)).toThrow();
  });
  it.each([0, 1, 2])("checks output from executing the Meteora configuration for curve %i", (i) => {
    const account = {
      data: [curves[i]!, "base64"] as const,
      owner: DBC,
      lamports: 0n,
      executable: false,
    };
    const c = validateCurve(production, i, account);
    expect(c.migrationQuoteThreshold).toBe([200n, 400n, 600n][i]! * 1000000000n);
    expect(c.creatorPermanentLockedLiquidityPercentage).toBe([100, 75, 50][i]);
    expect(c.migratedPoolFeeBps).toBe([100, 50, 150][i]);
    expect(c.feeClaimer).toBe(plan.owner);
    expect(crash(c, i, 365, production).runs).toBe(512);
    expect(() => validateCurve(development, i, account)).toThrow();
    expect(() => validateCurve(production, i, { ...account, owner: plan.owner })).toThrow();
    const src = readFileSync("public/launch/Policy.lean", "utf8");
    expect(sourceFor({ profile: i, limits: defaultLimits(i) }, src, production)).toContain(
      " = 0 := by decide",
    );
  });
});
