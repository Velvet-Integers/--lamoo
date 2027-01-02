import * as K from "@solana/kit";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base58 } from "@scure/base";
import { cluster, rpc, verified } from "./net";
import { digest } from "./policy";

const chain = "solana:devnet";
type Connect = { connect(): Promise<{ accounts: readonly WalletAccount[] }> };
type Sign = {
  signTransaction(req: {
    account: WalletAccount;
    chain: string;
    transaction: Uint8Array;
  }): Promise<readonly { signedTransaction: Uint8Array }[]>;
};
export const options = () =>
  getWallets()
    .get()
    .filter(
      (w) =>
        w.features["standard:connect"] &&
        w.features["solana:signTransaction"] &&
        w.chains.includes(chain),
    );
export async function connect(wallet: Wallet) {
  const { accounts } = await (wallet.features["standard:connect"] as Connect).connect();
  const account = accounts.find(
    (a) => a.chains.includes(chain) && a.features.includes("solana:signTransaction"),
  );
  if (!account) throw Error("Switch your wallet to Solana devnet and reconnect");
  const actor = K.createNoopSigner(K.address(account.address));
  return {
    actor,
    name: wallet.name,
    sign: async (transaction: Uint8Array) => {
      if (!wallet.accounts.some((a) => a.address === actor.address))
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
  return Error("Devnet simulation failed. Nothing sent. " + last.slice(0, 250));
}
export async function prepare(
  owner: K.TransactionSigner,
  profile: number,
  ins: readonly K.Instruction[],
) {
  await Promise.all([cluster(), verified(profile)]);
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
  if (wire.length > 1644) throw Error("Transaction exceeds the network packet limit");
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
    profile,
    owner: owner.address,
    delta: after - before,
    created: Date.now(),
    hash: digest(new Uint8Array(tx.messageBytes)),
  };
}
export type Review = Awaited<ReturnType<typeof prepare>>;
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
export async function submit(review: Review, w: Session, pending: (id: string) => void) {
  if (w.actor.address !== review.owner || Date.now() - review.created > 55000)
    throw Error("Review expired or wallet changed. Review again.");
  const signed = signedPacket(
    review,
    await w.sign(new Uint8Array(K.getTransactionEncoder().encode(review.tx))),
  );
  await Promise.all([cluster(), verified(review.profile)]);
  const wire = K.getBase64EncodedWireTransaction(signed);
  const { value: sim } = await rpc
    .simulateTransaction(wire, { encoding: "base64", sigVerify: true, commitment: "confirmed" })
    .send();
  if (sim.err) throw simError(sim.logs, sim.err);
  const id = K.getSignatureFromTransaction(signed);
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
    if (result?.err)
      throw Error("Devnet rejected this transaction. Inspect the signature for logs.");
    if (result?.confirmationStatus === "confirmed" || result?.confirmationStatus === "finalized")
      return id;
  }
  throw Error("Confirmation pending. Check the signature and refresh before trying again.");
}
