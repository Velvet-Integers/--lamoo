import { base58, hex } from "@scure/base";
import deployment from "./deployment.json";
import certificate from "./certificate.json";
import profiles from "./profiles.json";
import plan from "./mainnet.json";
import proof from "./mainnet-certificate.json";
import image from "./guard-image.json";
export { plan };
export const loader = "BPFLoaderUpgradeab1e11111111111111111111111";
export type Network = "devnet" | "mainnet";
export const networks = {
  devnet: {
    genesis: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
    label: "Devnet",
    url: "https://api.devnet.solana.com",
    chain: "solana:devnet",
  },
  mainnet: {
    genesis: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
    label: "Mainnet",
    url: "https://solana-rpc.publicnode.com",
    chain: "solana:mainnet",
  },
} as const;
export type Profile = Omit<(typeof profiles)[number], "signature"> & { signature?: string };
export type Registry = {
  network: Network;
  profiles: Profile[];
  certificate: typeof certificate;
  deployment: Omit<typeof deployment, "signature"> & { signature?: string; authority?: string };
};
export const development: Registry = { network: "devnet", profiles, certificate, deployment };
export function requestedNetwork(search: string): Network {
  const p = new URLSearchParams(search);
  const values = p.getAll("network");
  if (!values.length) return "devnet";
  if (values.length !== 1 || (values[0] !== "devnet" && values[0] !== "mainnet"))
    throw Error("Unknown Solana network. Choose devnet or mainnet.");
  return values[0];
}
export function passportUrl(net: Network, id = "") {
  const query = new URLSearchParams();
  if (net === "mainnet") query.set("network", "mainnet");
  if (id) query.set("passport", id);
  return "/launch" + (query.size ? "?" + query.toString() : "");
}
export function metadataURI(id: string, net: Network = "devnet") {
  const key = base58.decode(id);
  if (key.length !== 32) throw Error("Invalid passport address");
  return (
    "https://lamoo.app/api/launch-meta?" +
    (net === "mainnet" ? "network=mainnet&" : "") +
    "id=" +
    hex.encode(key)
  );
}
export function explorer(net: Network, id: string, kind: "address" | "tx" = "address") {
  return (
    "https://explorer.solana.com/" +
    kind +
    "/" +
    encodeURIComponent(id) +
    (net === "devnet" ? "?cluster=devnet" : "")
  );
}

export const production: Registry = {
  network: "mainnet",
  profiles: plan.profiles.map((p) => ({ ...p, address: "" })),
  certificate: proof,
  deployment: {
    program: plan.program,
    programData: plan.programData,
    authority: plan.owner,
    hash: image.hash,
    bytes: image.bytes,
  },
};
export function registered(raw: Uint8Array): Registry {
  if (raw.length !== 128 || hex.encode(raw.subarray(0, 32)) !== proof.root)
    throw Error("Mainnet registry does not match the certified policy.");
  const populated = production.profiles.map((p, i) => {
    const a = raw.subarray(32 + 32 * i, 64 + 32 * i);
    return { ...p, address: a.some(Boolean) ? base58.encode(a) : "" };
  });
  return { ...production, profiles: populated };
}
export function assertNetwork(network: Network, genesis: string) {
  if (networks[network].genesis !== genesis)
    throw Error("Wrong Solana network. Expected " + network + ". Nothing sent.");
}
