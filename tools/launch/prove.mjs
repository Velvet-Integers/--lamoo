import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { base58 } from "@scure/base";
import assert from "node:assert/strict";
const source = "public/launch/Policy.lean";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const proof = execFileSync("lean", [source], { encoding: "utf8" });
assert(!/sorryAx|^.*error:|#eval!|admit|unsafe/i.test(proof));
for (const n of ["noFalsePass", "noEarlyExit", "permanentFloor", "graduationFee"])
  assert(proof.includes("'" + n + "' depends on axioms: [propext, Classical.choice, Quot.sound]"));
const table = JSON.parse(proof.slice(proof.lastIndexOf("\n[") + 1));
const live = process.argv.includes("--mainnet");
const plan = JSON.parse(readFileSync("src/lib/lab/launch/mainnet.json"));
const profiles = live
  ? plan.profiles
  : JSON.parse(readFileSync("src/lib/lab/launch/profiles.json"));
const check = [];
for (const p of profiles)
  for (const s of [1e7, 1e8, 1e9])
    for (const f of [50, 100, 150])
      for (const l of [50, 75, 100])
        for (const d of [0, 30, 90, 365])
          check.push(
            (p.supply > s ? 1 : 0) |
              (p.fee > f ? 2 : 0) |
              (p.permanent < l ? 4 : 0) |
              (p.permanent < 100 && p.cliff < d * 86400 ? 8 : 0),
          );
assert.deepEqual(table, check);
const lean = execFileSync("lean", ["--version"], { encoding: "utf8" }).trim();
assert.match(lean, /version 4\.36\.0,/);
const src = hash(readFileSync(source)),
  root = hash(JSON.stringify(live ? { src, plan, table } : { src, profiles, table }));
const bytes = (b) => "{" + [...b].join(",") + "}";
const key = (k) => bytes(base58.decode(k));
const hex = (x) => bytes(Buffer.from(x, "hex"));
const hdr = `/* Generated from Lean. Regenerate with node tools/launch/prove.mjs. */
static const u8 masks[] = ${bytes(table)};
static const u8 policy[32] = ${hex(root)};
${live ? "static const u8 registrar[32] = " + key(plan.owner) + ";\nstatic const u8 directory[32] = " + key(plan.registry) + ";" : "static const u8 configs[3][32] = {" + profiles.map((p) => key(p.address)) + "};"}
static const u8 hashes[3][32] = {${profiles.map((p) => hex(p.hash))}};
static const u8 meteora[32] = ${key("dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN")};
static const u8 instructions[32] = ${key("Sysvar1nstructions1111111111111111111111111")};
`;
for (const [file, str] of [
  [live ? "tools/launch/mainnet/policy.h" : "tools/launch/policy.h", hdr],
  [
    live ? "src/lib/lab/launch/mainnet-certificate.json" : "src/lib/lab/launch/certificate.json",
    JSON.stringify({ lean, src, root, table }, null, 2) + "\n",
  ],
]) {
  if (process.argv.includes("--check")) assert.equal(readFileSync(file, "utf8"), str);
  else writeFileSync(file, str);
}
console.log(root, table.length, "checked decisions,", table.filter((n) => !n).length, "eligible");
