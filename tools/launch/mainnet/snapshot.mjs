// Fetch executable bytes from finalized program data, rather than loading a local SDK mock.
import * as M from "@meteora-ag/dynamic-bonding-curve-sdk";
import * as K from "@solana/kit";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { plan, loader } from "../../../.native/launch/vm/chain.mjs";
import { SOL } from "../../../.native/launch/vm/policy.mjs";
import { readRetry } from "../../../.native/launch/vm/net.mjs";

const pins = [
  [
    M.DYNAMIC_BONDING_CURVE_PROGRAM_ID,
    "e2bfc853c1a1778dd8ee40ea9a0f3edf5587442360c57c685e7e3024ad0cad47",
  ],
  [M.DAMM_V2_PROGRAM_ID, "d4fc8fcaab6d71d1515be7350324d5b767ccc3a68d16fd272809503b79e3c72f"],
  [M.METAPLEX_PROGRAM_ID, "31f0a627dba051a938de650464e55cc5397a4be0fd496929c1f9cf02fe5e9011"],
];
export async function snapshot(rpc) {
  const genesis = await readRetry(() => rpc.getGenesisHash().send());
  assert.equal(genesis, plan.genesis);
  const dir = ".native/launch/vm/";
  const read = { encoding: "base64", commitment: "finalized" };
  const keys = [M.DAMM_V2_MIGRATION_FEE_ADDRESS[6], SOL, await M.deriveDbcPoolAuthority()];
  const { value } = await readRetry(() => rpc.getMultipleAccounts(keys, read).send());
  assert(value.every(Boolean));
  const accounts = Object.fromEntries(keys.map((k, i) => [k, value[i]]));
  const get = async (key) => {
    const { value: a } = await readRetry(() => rpc.getAccountInfo(key, read).send());
    assert.equal(a.owner, loader);
    return Buffer.from(a.data[0], "base64");
  };
  for (const [i, [address, hash]] of pins.entries()) {
    const program = await get(address);
    assert.equal(program.readUInt32LE(0), 2);
    const data = await get(K.getAddressDecoder().decode(program.subarray(4)));
    assert.equal(data.readUInt32LE(0), 3);
    const binary = data.subarray(45);
    assert.equal(
      createHash("sha256").update(binary).digest("hex"),
      hash,
      "Program changed. Review its release before changing the digest.",
    );
    writeFileSync(dir + i + ".so", binary);
    console.log("Verified executable", address);
  }
  const programs = pins.map(([key]) => key);
  writeFileSync(
    dir + "accounts.json",
    JSON.stringify({ programs, accounts }, (_, v) => (typeof v === "bigint" ? String(v) : v)),
  );
  return genesis;
}
