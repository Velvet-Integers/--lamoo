// Only snapshot and read-only RPC methods access mainnet. All writes are local.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import * as K from "@solana/kit";
import { snapshot } from "./snapshot.mjs";
import { activation, estimate, buildStep, steps } from "../../../.native/launch/vm/install.mjs";
import { marketApi, makeRpc } from "../../../.native/launch/vm/net.mjs";
import { plan } from "../../../.native/launch/vm/chain.mjs";
import { digest, defaultLimits } from "../../../.native/launch/vm/policy.mjs";
import { crash } from "../../../.native/launch/vm/stress.mjs";
import { signedPacket } from "../../../.native/launch/vm/wallet.mjs";
import curves from "./curves.json" with { type: "json" };

const publicRpc = makeRpc("mainnet");
const genesis = await snapshot(publicRpc);
const vm = spawn("python3", ["tools/launch/mainnet/solvm.py"], {
  stdio: ["pipe", "pipe", "inherit"],
});
const response = createInterface({ input: vm.stdout })[Symbol.asyncIterator]();
let queue = Promise.resolve();
function request(data) {
  const reply = queue.then(async () => {
    vm.stdin.write(JSON.stringify(data) + "\n");
    const line = await response.next();
    if (line.done) throw Error("LiteSVM terminated");
    const result = JSON.parse(line.value);
    if (result?.error) throw Error(JSON.stringify(result));
    return result;
  });
  queue = reply.then(
    () => {},
    () => {},
  );
  return reply;
}
const read = async (keys) =>
  (await request({ get: keys })).map((a) => a && { ...a, lamports: BigInt(a.lamports) });
const rpc = new Proxy(
  {},
  {
    get(_, method) {
      return (...args) => ({
        send: async () => {
          if (method === "getMultipleAccounts") return { value: await read(args[0]) };
          if (method === "getAccountInfo") return { value: (await read([args[0]]))[0] };
          if (method === "getMinimumBalanceForRentExemption")
            return BigInt(await request({ rent: Number(args[0]) }));
          if (method === "getGenesisHash") return genesis;
          if (
            ![
              "getEpochInfo",
              "getLatestBlockhash",
              "getFeeForMessage",
              "getSlot",
              "getBlockTime",
            ].includes(method)
          )
            throw Error("Unexpected RPC " + String(method));
          return publicRpc[method](...args).send();
        },
      });
    },
  },
);
let blockhash;
async function tick(seconds = 1) {
  blockhash = await request({ tick: seconds });
}
const operator = K.createNoopSigner(K.address(plan.owner));
const w = await K.generateKeyPairSigner();
const user = await K.generateKeyPairSigner();
async function execute(ins, payer) {
  const msg = K.pipe(
    K.createTransactionMessage({ version: 0 }),
    (m) => K.setTransactionMessageFeePayerSigner(payer, m),
    (m) =>
      K.setTransactionMessageLifetimeUsingBlockhash({ blockhash, lastValidBlockHeight: 50000n }, m),
    (m) => K.appendTransactionMessageInstructions(ins, m),
  );
  const tx = await K.partiallySignTransactionMessageWithSigners(msg);
  const encoded = Uint8Array.from(K.getTransactionEncoder().encode(tx));
  assert(encoded.length <= 1232);
  if (payer !== operator) {
    // Route each ephemeral signature through the same message and signature checks as the browser.
    const unsigned = { ...tx, signatures: { ...tx.signatures, [payer.address]: null } };
    const review = {
      tx: unsigned,
      owner: payer.address,
      hash: digest(new Uint8Array(tx.messageBytes)),
    };
    const packet = signedPacket(review, encoded);
    assert.deepEqual(packet.signatures, tx.signatures);
    assert.throws(
      () => signedPacket(review, K.getTransactionEncoder().encode(unsigned)),
      /signature/,
    );
    const other = encoded.slice();
    other[other.length - 1] ^= 1;
    assert.throws(() => signedPacket(review, other), /reviewed message/);
  }
  const result = await request({ tx: Buffer.from(encoded).toString("base64") });
  console.log(encoded.length, "bytes", result.cu, "CU");
}
try {
  for (const who of [operator, w, user]) await request({ fund: who.address });
  await tick(Math.floor(Date.now() / 1000));
  let state = await activation(rpc);
  const costs = await estimate(rpc, state);
  await assert.rejects(() => buildStep(rpc, w, state, costs), /operator/);
  for (let n = 0; n < steps; n++) {
    console.log("Local setup", state.stage + 1, state.title);
    assert.equal(state.stage, n);
    const ix = await buildStep(rpc, operator, state, costs);
    await execute(ix, operator);
    await tick();
    state = await activation(rpc);
  }
  assert(state.ready);
  await request({ verify: true });
  const api = marketApi(state.registry, rpc);
  const configs = await read(state.registry.profiles.map((p) => p.address));
  assert.deepEqual(
    configs.map((q) => q.data[0]),
    curves,
  );
  async function open(profile, fail = false) {
    const key = await K.generateKeyPairSigner();
    const draft = {
      profile,
      limits: defaultLimits(profile),
      name: "Lamoo curve " + profile,
      symbol: "TEST",
      bounty: 5000000,
      seconds: 60,
    };
    if (fail) draft.limits[2] = 2;
    await execute(await api.propose(draft, w, key), w);
    await tick();
    return api.loadRecord(key.address);
  }
  const blocked = await open(2, true);
  assert.equal(blocked.mask, 4);
  assert.throws(() => api.claim(blocked, w, 2), /different signer/);
  const claim = api.claim(blocked, user, 2);
  await execute(claim, user);
  await tick();
  assert.equal((await api.loadRecord(blocked.id)).winner, user.address);
  await assert.rejects(() => execute(claim, user), /Custom\(13\)|custom program error: 0xd/);
  const passing = await open(0);
  await assert.rejects(
    () => execute(api.retire(passing, w), w),
    /Custom\(17\)|custom program error: 0x11/,
  );
  assert.equal((await api.loadRecord(passing.id)).phase, 1);
  await tick(61);
  await execute(api.retire(passing, w), w);
  assert.equal((await api.loadRecord(passing.id)).phase, 4);
  for (let i = 0; i < 3; i++) {
    const p = await open(i);
    const mint = await K.generateKeyPairSigner();
    const launch = await api.launch(p, w, mint);
    await assert.rejects(() => execute(launch, w), /Custom\(17\)|custom program error: 0x11/);
    assert.equal((await read([mint.address]))[0], null);
    await tick(61);
    await execute(launch, w);
    await tick();
    const record = await api.loadRecord(p.id);
    assert.equal(record.mint, mint.address);
    const c = await api.verified(i);
    assert.equal(crash(c, i, 365, state.registry).runs, 512);
    assert.equal(c.migrationQuoteThreshold, BigInt(plan.profiles[i].threshold));
    for (const [sell, amount] of [
      [false, 1000000000n],
      [true, 100000000n],
      [false, (c.migrationQuoteThreshold * 11n) / 10n],
    ]) {
      const m = await api.poolState(record);
      const t = await api.trade(m, c, w, sell, amount);
      await execute(t.instructions, w);
      await tick(3);
    }
    const m = await api.poolState(record);
    assert(m.v.poolState.quoteReserve >= c.migrationQuoteThreshold);
    await execute(await api.migrate(m, c, w), w);
    await tick();
    const { damm } = await api.evidence(record);
    assert(damm);
    const { permanentLockLiquidity: locked, liquidity } = damm.d;
    assert(liquidity > 0n);
    const delta = locked - (liquidity * BigInt(plan.profiles[i].permanent)) / 100n;
    console.log(
      "Local DAMM v2",
      m.v.poolState.quoteReserve,
      "lamports. Lock rounding difference",
      delta,
    );
    assert(delta >= -1n && delta <= 1n);
  }
  console.log("Local rehearsal passed. No transactions broadcast.");
} finally {
  vm.stdin.end();
}
