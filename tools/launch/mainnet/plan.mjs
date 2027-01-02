import {
  address,
  createAddressWithSeed,
  getProgramDerivedAddress,
  getAddressEncoder,
} from "@solana/kit";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const owner = address("42icp16Rn22oX767i6Wv1BDYWnQf2ZsX72i3uEB1RjWy");
const loader = address("BPFLoaderUpgradeab1e11111111111111111111111");
const seed = { program: "lamoo.guard.v1", buffer: "lamoo.upload.v1", registry: "lamoo.curves.v1" };
const derived = (name, programAddress = loader) =>
  createAddressWithSeed({ baseAddress: owner, programAddress, seed: seed[name] });
const program = await derived("program"),
  buffer = await derived("buffer"),
  registry = await derived("registry", program);
const [programData] = await getProgramDerivedAddress({
  programAddress: loader,
  seeds: [getAddressEncoder().encode(program)],
});
const file = "src/lib/lab/launch/mainnet.json";
const data = JSON.parse(readFileSync("src/lib/lab/launch/profiles.json"));
const hash = (v) => createHash("sha256").update(v).digest("hex");
const fixture = JSON.parse(readFileSync("tools/launch/mainnet/curves.json"));
const profiles = data.map(({ address, signature, ...p }, i) => {
  const b = Buffer.from(fixture[i], "base64");
  assert.equal(b.length, 1048);
  return { ...p, threshold: [200, 400, 600][i] * 1e9, hash: hash(b) };
});
const output =
  JSON.stringify(
    {
      genesis: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
      owner,
      program,
      programData,
      buffer,
      registry,
      seed,
      profiles,
    },
    null,
    2,
  ) + "\n";
if (process.argv.includes("--check")) assert.equal(readFileSync(file, "utf8"), output);
else writeFileSync(file, output);
console.log("Guard", program, "registry", registry);
