import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { isAddress } from "./siws";

/** A wallet the person connected in this page. Connecting only reveals the public address. */
export type Connected = {
  name: string;
  address: string;
  /** Asks the wallet to sign this exact text off-chain. Never a transaction. */
  sign(message: string): Promise<Uint8Array>;
  /** Reports the wallet's current address when it changes, or null when it disconnects or locks. */
  watch(cb: (address: string | null) => void): () => void;
};
export type WalletOption = {
  id: string;
  name: string;
  connect(): Promise<Connected>;
  watch(address: string, callback: Parameters<Connected["watch"]>[0]): () => void;
};

export class WalletError extends Error {}
const explain = (e: unknown, name: string): WalletError => {
  if (e instanceof WalletError) return e;
  const code = (e as { code?: unknown } | null)?.code;
  const text = e instanceof Error ? e.message.toLowerCase() : "";
  if (code === 4001 || /reject|denied|declin|cancel/.test(text))
    return new WalletError(`${name} declined the request. Nothing was signed.`);
  if (/lock/.test(text)) return new WalletError(`${name} is locked. Unlock it and try again.`);
  return new WalletError(`${name} could not finish the request. Unlock the wallet and try again.`);
};

type Feature<T> = T | undefined;
type ConnectFeature = {
  connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }>;
};
type SignFeature = {
  signMessage(
    ...inputs: { account: WalletAccount; message: Uint8Array }[]
  ): Promise<readonly { signature: Uint8Array }[]>;
};
type EventsFeature = {
  on(event: "change", cb: (p: { accounts?: readonly WalletAccount[] }) => void): () => void;
};

const usable = (w: Wallet) =>
  w.chains.some((c) => c.startsWith("solana:")) &&
  "standard:connect" in w.features &&
  "solana:signMessage" in w.features;

function standard(w: Wallet): WalletOption {
  const option: WalletOption = {
    id: "standard:" + w.name,
    name: w.name,
    watch(address, cb) {
      const events = w.features["standard:events"] as Feature<EventsFeature>;
      if (!events) return () => undefined;
      return events.on("change", (p) => {
        if (!p.accounts) return;
        cb(
          p.accounts.some((a) => a.address === address)
            ? address
            : (p.accounts[0]?.address ?? null),
        );
      });
    },
    async connect() {
      try {
        const connect = w.features["standard:connect"] as Feature<ConnectFeature>;
        const sign = w.features["solana:signMessage"] as Feature<SignFeature>;
        if (!connect || !sign) throw new WalletError(`${w.name} cannot sign messages.`);
        const { accounts } = await connect.connect();
        const account = accounts.find(
          (a) => a.chains.some((c) => c.startsWith("solana:")) && isAddress(a.address),
        );
        if (!account) throw new WalletError(`${w.name} did not share a Solana address.`);
        return {
          name: w.name,
          address: account.address,
          async sign(message) {
            try {
              const out = await sign.signMessage({
                account,
                message: new TextEncoder().encode(message),
              });
              const signature = out[0]?.signature;
              if (!signature) throw new WalletError(`${w.name} returned no signature.`);
              return signature;
            } catch (e) {
              throw explain(e, w.name);
            }
          },
          watch: (cb) => option.watch(account.address, cb),
        };
      } catch (e) {
        throw explain(e, w.name);
      }
    },
  };
  return option;
}

type Injected = {
  publicKey?: { toString(): string } | null;
  connect(): Promise<unknown>;
  signMessage(
    message: Uint8Array,
    display?: string,
  ): Promise<{ signature: Uint8Array } | Uint8Array>;
  on?(event: string, cb: (arg?: { toString(): string } | null) => void): unknown;
  off?(event: string, cb: (arg?: { toString(): string } | null) => void): unknown;
  removeListener?(event: string, cb: (arg?: { toString(): string } | null) => void): unknown;
};
const isInjected = (p: unknown): p is Injected =>
  typeof p === "object" &&
  p !== null &&
  typeof (p as Injected).connect === "function" &&
  typeof (p as Injected).signMessage === "function";

function injected(name: string, p: Injected): WalletOption {
  const option: WalletOption = {
    id: "injected:" + name,
    name,
    watch(_address, cb) {
      if (!p.on) return () => undefined;
      const changed = (key?: { toString(): string } | null) => cb(key ? key.toString() : null);
      const gone = () => cb(null);
      p.on("accountChanged", changed);
      p.on("disconnect", gone);
      return () => {
        const off = p.off?.bind(p) ?? p.removeListener?.bind(p);
        off?.("accountChanged", changed);
        off?.("disconnect", gone);
      };
    },
    async connect() {
      try {
        await p.connect();
        const address = p.publicKey?.toString() ?? "";
        if (!isAddress(address)) throw new WalletError(`${name} did not share a Solana address.`);
        return {
          name,
          address,
          async sign(message) {
            try {
              const out = await p.signMessage(new TextEncoder().encode(message), "utf8");
              const signature = out instanceof Uint8Array ? out : out.signature;
              if (!(signature instanceof Uint8Array))
                throw new WalletError(`${name} returned no signature.`);
              return signature;
            } catch (e) {
              throw explain(e, name);
            }
          },
          watch: (cb) => option.watch(address, cb),
        };
      } catch (e) {
        throw explain(e, name);
      }
    },
  };
  return option;
}

/** Wallets found in this browser: Wallet Standard first, then providers that only inject themselves. */
export function listWallets(): WalletOption[] {
  if (typeof window === "undefined") return [];
  const out = getWallets().get().filter(usable).map(standard);
  const names = new Set(out.map((o) => o.name.toLowerCase()));
  const w = window as unknown as {
    phantom?: { solana?: unknown };
    solflare?: unknown;
    backpack?: unknown;
    solana?: unknown;
  };
  const seen = new Set<unknown>();
  for (const [name, p] of [
    ["Phantom", w.phantom?.solana],
    ["Solflare", w.solflare],
    ["Backpack", w.backpack],
    ["Browser wallet", w.solana],
  ] as const) {
    if (!isInjected(p) || seen.has(p)) continue;
    seen.add(p);
    if (names.has(name.toLowerCase()) || (name === "Browser wallet" && out.length > 0)) continue;
    names.add(name.toLowerCase());
    out.push(injected(name, p));
  }
  return out;
}

export function watchWallets(cb: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const api = getWallets();
  const a = api.on("register", cb);
  const b = api.on("unregister", cb);
  return () => {
    a();
    b();
  };
}
