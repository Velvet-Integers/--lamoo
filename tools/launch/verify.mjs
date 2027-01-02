// Read-only devnet audit. Requires Node 24. No wallet and no transaction submission.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { base58 } from "@scure/base";
import { createSolanaRpc } from "@solana/kit";
import {
  getPoolConfigDecoder,
  getVirtualPoolDecoder,
  deriveDbcPoolAddress,
  deriveDammV2PoolAddress,
  DAMM_V2_MIGRATION_FEE_ADDRESS,
  DYNAMIC_BONDING_CURVE_PROGRAM_ID,
  DAMM_V2_PROGRAM_ID,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { getPoolDecoder } from "@meteora-ag/cp-amm-sdk";
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const root = "src/lib/lab/launch/";
const profiles = json(root + "profiles.json"),
  proof = json(root + "certificate.json"),
  deploy = json(root + "deployment.json");
const rows = json("tools/launch/receipts.json");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const rpc = createSolanaRpc("https://api.devnet.solana.com");
const sol = "So11111111111111111111111111111111111111112";
const loader = "BPFLoaderUpgradeab1e11111111111111111111111";
const key = (bytes, n) => base58.encode(bytes.subarray(n, n + 32));
const read = async (list) =>
  (
    await rpc.getMultipleAccounts(list, { commitment: "finalized", encoding: "base64" }).send()
  ).value.map((o, i) => {
    assert(o, "Missing account " + list[i]);
    return { ...o, bytes: Buffer.from(o.data[0], "base64") };
  });
assert.equal(await rpc.getGenesisHash().send(), "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG");
assert.equal(hash(readFileSync("public/launch/Policy.lean")), proof.src);
assert.equal(hash(JSON.stringify({ src: proof.src, profiles, table: proof.table })), proof.root);
const [program, data, ...rest] = await read([
  deploy.program,
  deploy.programData,
  ...profiles.map((p) => p.address),
  ...rows.map((r) => r.passport),
]);
assert(program.executable && program.owner === loader && data.owner === loader);
assert.equal(key(program.bytes, 4), deploy.programData);
assert.equal(hash(data.bytes.subarray(45, 45 + deploy.bytes)), deploy.hash);
assert(!data.bytes.subarray(45 + deploy.bytes).some(Boolean));
console.log("Guard matched", deploy.hash);
for (const [i, p] of profiles.entries()) {
  const a = rest[i];
  assert.equal(a.owner, DYNAMIC_BONDING_CURVE_PROGRAM_ID);
  assert.equal(hash(a.bytes), p.hash);
  const c = getPoolConfigDecoder().decode(a.bytes);
  assert.equal(c.quoteMint, sol);
  assert.equal(c.preMigrationTokenSupply, BigInt(p.supply) * 1000000n);
  assert.equal(c.postMigrationTokenSupply, c.preMigrationTokenSupply);
  assert.equal(c.creatorPermanentLockedLiquidityPercentage, p.permanent);
  assert.equal(c.creatorLiquidityVestingInfo.cliffDurationFromMigrationTime, p.cliff);
  assert.equal(c.migrationQuoteThreshold, BigInt(p.threshold));
  assert.equal(c.migratedPoolFeeBps, p.fee);
  assert.equal(c.poolFees.baseFee.cliffFeeNumerator, BigInt(p.fee) * 100000n);
}
const launched = [];
for (const [i, r] of rows.entries()) {
  const a = rest[i + profiles.length],
    b = a.bytes;
  assert.equal(a.owner, deploy.program);
  assert.equal(b.subarray(0, 8).toString(), "LAMOO_01");
  assert.equal(b.subarray(192).toString("hex"), proof.root);
  const n = b.subarray(10, 14).reduce((v, j, k) => v * (k === 3 ? 4 : 3) + j, b[9]);
  assert.equal(b[14], proof.table[n]);
  const tx = r.transactions;
  assert.equal(b[8], tx.claim ? 2 : tx.retire ? 4 : 3);
  assert.equal(b.readBigUInt64LE(32), 5000000n);
  assert.equal(a.lamports, 3000000n);
  if (tx.claim) {
    assert.equal(b[14], 4);
    assert.equal(b[15], 3);
    assert.notEqual(key(b, 40), key(b, 72));
  } else {
    assert.equal(b[14], 0);
    assert(b.readBigUInt64LE(184) >= b.readBigUInt64LE(24));
  }
  if (tx.launch) {
    const mint = key(b, 72),
      pool = key(b, 104),
      p = profiles[b[9]];
    assert.equal(pool, await deriveDbcPoolAddress(sol, mint, p.address));
    launched.push({ name: r.name, p, mint, pool, graduated: !!tx.migrate });
  } else console.log(r.name, r.passport);
}
const accounts = await read(launched.flatMap((x) => [x.mint, x.pool]));
const targets = [];
for (const [i, x] of launched.entries()) {
  const m = accounts[2 * i],
    pool = accounts[2 * i + 1];
  assert.equal(m.owner, "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  assert.equal(m.bytes.readUInt32LE(0), 0);
  assert.equal(m.bytes.readUInt32LE(46), 0);
  assert(m.bytes.readBigUInt64LE(36) <= BigInt(x.p.supply) * 1000000n);
  assert.equal(pool.owner, DYNAMIC_BONDING_CURVE_PROGRAM_ID);
  const v = getVirtualPoolDecoder().decode(pool.bytes).poolState;
  assert.equal(v.baseMint, x.mint);
  assert.equal(v.config, x.p.address);
  console.log(x.name, x.mint, "quote lamports", v.quoteReserve);
  if (x.graduated) assert(v.isMigrated);
  if (v.isMigrated)
    targets.push({
      ...x,
      id: await deriveDammV2PoolAddress(DAMM_V2_MIGRATION_FEE_ADDRESS[6], x.mint, sol),
    });
}
const pools = await read(targets.map((t) => t.id));
for (const [i, t] of targets.entries()) {
  assert.equal(pools[i].owner, DAMM_V2_PROGRAM_ID);
  const v = getPoolDecoder().decode(pools[i].bytes);
  assert.equal(v.tokenAMint, t.mint);
  assert.equal(v.tokenBMint, sol);
  assert.equal(
    Buffer.from(v.poolFees.baseFee.baseFeeInfo.data).readBigUInt64LE(),
    BigInt(t.p.fee) * 100000n,
  );
  assert.equal(v.poolFees.dynamicFee.initialized, 0);
  assert(v.permanentLockLiquidity > 0n && v.permanentLockLiquidity <= v.liquidity);
  console.log("DAMM v2", t.id, "locked / current", v.permanentLockLiquidity, v.liquidity);
}
const tx = [
  deploy.signature,
  ...profiles.map((p) => p.signature),
  ...rows.flatMap((r) => Object.values(r.transactions)),
];
const status = (await rpc.getSignatureStatuses(tx, { searchTransactionHistory: true }).send())
  .value;
for (const [i, s] of status.entries()) {
  assert(s, "Devnet history unavailable for " + tx[i]);
  assert.equal(s.err, null);
  assert.equal(s.confirmationStatus, "finalized");
}
console.log(tx.length, "finalized devnet transactions");
