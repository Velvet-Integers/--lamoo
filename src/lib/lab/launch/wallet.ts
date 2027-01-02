import * as K from "@solana/kit";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base58 } from "@scure/base";
import { cluster, type MarketApi, type LaunchRPC } from "./net";
import { networks, plan, type Network } from "./chain";
import { activation, buildStep, estimate } from "./install";
import { digest } from "./policy";

type Connect = { connect(): Promise<{ accounts: readonly WalletAccount[] }> };
type Sign = {
  signTransaction(req: {
    account: WalletAccount;
    chain: string;
    transaction: Uint8Array;
  }): Promise<readonly { signedTransaction: Uint8Array }[]>;
};
export const options = (network: Network) =>
  getWallets()
    .get()
    .filter(
      (w) =>
        w.features["standard:connect"] &&
        w.features["solana:signTransaction"] &&
        w.chains.includes(networks[network].chain),
    );
export async function connect(wallet: Wallet, network: Network) {
  const { chain } = networks[network];
  const { accounts } = await (wallet.features["standard:connect"] as Connect).connect();
  const account = accounts.find(
    (a) => a.chains.includes(chain) && a.features.includes("solana:signTransaction"),
  );
  if (!account) throw Error("Switch your wallet to Solana " + network + " and reconnect");
  const actor = K.createNoopSigner(K.address(account.address));
  return {
    actor,
    network,
    name: wallet.name,
    sign: async (transaction: Uint8Array) => {
      if (!wallet.accounts.some((a) => a.address === actor.address && a.chains.includes(chain)))
        throw Error("Wallet changed. Reconnect before signing.");
      const [s] = await (wallet.features["solana:signTransaction"] as Sign).signTransaction({
        account,
        chain,
        transaction,
      });
      if (!s) throw Error("Wallet did not sign");
      return s.signedTransaction;
    },
  };
}
export type Session = Awaited<ReturnType<typeof connect>>;
function simError(logs: readonly string[] | null, err: unknown) {
  const last =
    logs
      ?.filter((x) => /Error Message|insufficient|failed:/.test(x))
      .slice(-2)
      .join(" ") || JSON.stringify(err, (_, v) => (typeof v === "bigint" ? String(v) : v));
  return Error("Simulation failed. Nothing sent. " + last.slice(0, 250));
}
export async function prepare(
  api: MarketApi,
  owner: K.TransactionSigner,
  profile: number,
  ins: readonly K.Instruction[],
) {
  return simulate(api.rpc, api.registry.network, owner, ins, async () => {
    await api.verified(profile);
  });
}
export async function prepareInstall(rpc: LaunchRPC, w: Session, stage: number) {
  if (w.network !== "mainnet" || w.actor.address !== plan.owner)
    throw Error("Connect the mainnet operator wallet.");
  const check = async () => {
    const state = await activation(rpc);
    if (state.ready || state.stage !== stage)
      throw Error("Deployment state changed. Refresh before proceeding.");
    return state;
  };
  const state = await check(),
    costs = await estimate(rpc, state);
  if (state.balance < costs.required) throw Error("Insufficient SOL for the remaining deployment.");
  const ins = await buildStep(rpc, w.actor, state, costs);
  return simulate(rpc, "mainnet", w.actor, ins, check);
}
async function simulate(
  rpc: LaunchRPC,
  network: Network,
  owner: K.TransactionSigner,
  ins: readonly K.Instruction[],
  check: () => Promise<unknown>,
) {
  await Promise.all([cluster(rpc, network), check()]);
  const [{ value: bh }, { value: before }] = await Promise.all([
    rpc.getLatestBlockhash({ commitment: "confirmed" }).send(),
    rpc.getBalance(owner.address, { commitment: "confirmed" }).send(),
  ]);
  const msg = K.pipe(
    K.createTransactionMessage({ version: 0 }),
    (x) => K.setTransactionMessageFeePayerSigner(owner, x),
    (x) => K.setTransactionMessageLifetimeUsingBlockhash(bh, x),
    (x) => K.appendTransactionMessageInstructions(ins, x),
  );
  const tx = await K.partiallySignTransactionMessageWithSigners(msg);
  const wire = K.getBase64EncodedWireTransaction(tx);
  if (K.getTransactionEncoder().encode(tx).length > 1232)
    throw Error("Transaction exceeds the network packet limit");
  const { value: sim } = await rpc
    .simulateTransaction(wire, {
      encoding: "base64",
      commitment: "confirmed",
      sigVerify: false,
      accounts: { addresses: [owner.address], encoding: "base64" },
    })
    .send();
  if (sim.err) throw simError(sim.logs, sim.err);
  const after = sim.accounts?.[0]?.lamports;
  if (after == null) throw Error("No post-simulation balance. Nothing sent.");
  return {
    tx,
    network,
    rpc,
    check,
    expiry: bh.lastValidBlockHeight,
    owner: owner.address,
    delta: after - before,
    created: Date.now(),
    hash: digest(new Uint8Array(tx.messageBytes)),
  };
}
export type Review = Awaited<ReturnType<typeof prepare>>;
export type Pending = {
  signature: string;
  network: Network;
  expiry: string;
  owner: string;
  record: string;
  action: string;
};
const pendingKey = (network: Network) => "lamoo.tx." + network;
export function pendingReceipt(network: Network): Pending | undefined {
  try {
    const r = JSON.parse(localStorage.getItem(pendingKey(network)) || "null") as Pending | null;
    if (
      r &&
      r.network === network &&
      K.isSignature(r.signature) &&
      K.isAddress(r.owner) &&
      K.isAddress(r.record) &&
      typeof r.action === "string" &&
      /^\d{1,20}$/.test(r.expiry)
    )
      return r;
  } catch {
    /* A missing browser history never triggers a send. */
  }
  return undefined;
}
export function clearReceipt(network: Network, id: string) {
  if (pendingReceipt(network)?.signature === id) localStorage.removeItem(pendingKey(network));
}
export async function resolveReceipt(rpc: LaunchRPC, receipt: Pending) {
  await cluster(rpc, receipt.network);
  const { value } = await rpc
    .getSignatureStatuses([K.signature(receipt.signature)], { searchTransactionHistory: true })
    .send();
  const state = value[0];
  if (state?.err) return "failed";
  if (state?.confirmationStatus === "finalized") return "finalized";
  if (
    !state &&
    (await rpc.getBlockHeight({ commitment: "finalized" }).send()) > BigInt(receipt.expiry)
  )
    return "expired";
  return "pending";
}

export function signedPacket(review: Review, bytes: Uint8Array) {
  const response = K.getTransactionDecoder().decode(bytes);
  const { tx, owner } = review;
  if (
    digest(new Uint8Array(response.messageBytes)) !== review.hash ||
    digest(new Uint8Array(tx.messageBytes)) !== review.hash
  )
    throw Error("Wallet changed the reviewed message. Nothing sent.");
  const signatures: K.Transaction["signatures"] = {
    ...tx.signatures,
    [owner]: response.signatures[owner] ?? null,
  };
  for (const pub of Object.keys(tx.signatures)) {
    const sig = signatures[K.address(pub)];
    if (
      !sig ||
      !ed25519.verify(new Uint8Array(sig), new Uint8Array(tx.messageBytes), base58.decode(pub), {
        zip215: false,
      })
    )
      throw Error("Missing or invalid signature. Nothing sent.");
  }
  const signed = { ...tx, signatures };
  K.assertIsFullySignedTransaction(signed);
  return signed;
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export async function submit(
  review: Review,
  w: Session,
  pending: (id: string) => void,
  record: string,
  action: string,
) {
  const { rpc, network } = review;
  if (pendingReceipt(network))
    throw Error("Check your pending transaction before submitting another.");
  if (w.network !== network) throw Error("Wallet network changed. Reconnect.");
  await Promise.all([cluster(rpc, network), review.check()]);

  if (w.actor.address !== review.owner || Date.now() - review.created > 55000)
    throw Error("Review expired or wallet changed. Review again.");
  const signed = signedPacket(
    review,
    await w.sign(new Uint8Array(K.getTransactionEncoder().encode(review.tx))),
  );
  await Promise.all([cluster(rpc, network), review.check()]);
  if (Date.now() - review.created > 55000)
    throw Error("Wallet approval took too long. Review again. Nothing sent.");
  const wire = K.getBase64EncodedWireTransaction(signed);
  const { value: before } = await rpc
    .getBalance(w.actor.address, { commitment: "confirmed" })
    .send();
  const { value: sim } = await rpc
    .simulateTransaction(wire, {
      encoding: "base64",
      sigVerify: true,
      commitment: "confirmed",
      accounts: { addresses: [w.actor.address], encoding: "base64" },
    })
    .send();
  if (sim.err) throw simError(sim.logs, sim.err);
  const after = sim.accounts?.[0]?.lamports;
  if (after == null || after - before < review.delta)
    throw Error("The simulated wallet balance change got worse. Nothing sent. Review again.");
  const id = K.getSignatureFromTransaction(signed);
  const receipt: Pending = {
    signature: id,
    network,
    owner: w.actor.address,
    expiry: review.expiry.toString(),
    record,
    action,
  };
  if (pendingReceipt(network)) throw Error("Another submission is pending. Check it first.");
  try {
    localStorage.setItem(pendingKey(network), JSON.stringify(receipt));
  } catch {
    throw Error("Enable browser storage for transaction recovery. Nothing sent.");
  }
  pending(id);
  try {
    const sig = await rpc
      .sendTransaction(wire, {
        encoding: "base64",
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 2n,
      })
      .send();
    if (sig !== id) throw Error("Unexpected transaction ID");
  } catch {
    throw Error("RPC did not confirm submission. Check the signature before trying again.");
  }
  for (let i = 0; i < 28; i++) {
    await wait(1500);
    const s = await rpc
      .getSignatureStatuses([id])
      .send()
      .catch(() => null);
    const result = s?.value[0];
    if (result?.err) {
      clearReceipt(network, id);
      throw Error("Solana rejected this transaction. Inspect the signature for logs.");
    }
    if (
      result?.confirmationStatus === "finalized" ||
      (network === "devnet" && result?.confirmationStatus === "confirmed")
    ) {
      clearReceipt(network, id);
      return id;
    }
  }
  throw Error("Confirmation pending. Check the signature and refresh before trying again.");
}
