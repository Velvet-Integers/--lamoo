import { base58, hex } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { z } from "zod";
import profiles from "./profiles.json";
import certificate from "./certificate.json";
import { development, networks, plan, type Registry } from "./chain";
export { metadataURI } from "./chain";
export { profiles, certificate };
export const DEVNET = networks.devnet.genesis;
export const DBC = "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN";
export const DAMM = "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG";
export const SOL = "So11111111111111111111111111111111111111112";
export const choices = [
  [10_000_000, 100_000_000, 1_000_000_000],
  [50, 100, 150],
  [50, 75, 100],
  [0, 30, 90, 365],
];
export const ruleNames = [
  "Maximum supply",
  "Maximum base fee",
  "Permanent LP floor",
  "Minimum LP hold",
];
export const names = ["Vault", "Vesting", "Liquid"];
export const states = ["", "Review", "Blocked", "Launched", "Retired"];
export const enc = (s: string) => new TextEncoder().encode(s);
export const digest = (v: Uint8Array | string) =>
  hex.encode(sha256(typeof v === "string" ? enc(v) : v));
export const reserve = 3_000_000;
export const launchSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[a-zA-Z0-9 .-]+$/),
  symbol: z
    .string()
    .min(1)
    .max(10)
    .regex(/^[A-Z0-9]+$/),
  profile: z.number().int().min(0).max(2),
  limits: z.tuple([
    z.number().int().min(0).max(2),
    z.number().int().min(0).max(2),
    z.number().int().min(0).max(2),
    z.number().int().min(0).max(3),
  ]),
  seconds: z.number().int().min(60).max(604800),
  bounty: z.number().int().min(1_000_000).max(1_000_000_000),
});
export type Draft = z.infer<typeof launchSchema>;
export type Passport = Draft & {
  id: string;
  owner: string;
  mask: number;
  phase: number;
  opened: number;
  until: number;
  closed: number;
  winner?: string;
  mint?: string;
  pool?: string;
  claim?: number;
};
export function defaultLimits(i: number): Draft["limits"] {
  const p = profiles[i]!;
  return [
    choices[0]!.indexOf(p.supply),
    choices[1]!.indexOf(p.fee),
    choices[2]!.indexOf(p.permanent),
    i === 0 ? 3 : i === 1 ? 1 : 0,
  ];
}
export function inspect(d: Pick<Draft, "limits" | "profile">, registry: Registry = development) {
  const { profiles, certificate } = registry;
  const { limits: l, profile: i } = d,
    p = profiles[i];
  if (
    !p ||
    (registry.network === "mainnet" &&
      Object.entries(plan.profiles[i]!).some(([k, v]) => p[k as keyof typeof p] !== v)) ||
    l.length !== 4 ||
    !Number.isInteger(i) ||
    l.some((v, j) => !Number.isInteger(v) || choices[j]?.[v] === undefined)
  )
    throw Error("Unknown terms");
  const slot = l.reduce((a, b, j) => a * choices[j]!.length + b, i);
  const bounds = l.map((v, j) => choices[j]![v]!);
  const actual = [p.supply, p.fee, p.permanent, p.permanent === 100 ? Infinity : p.cliff / 86400];
  const mask = bounds.reduce(
    (m, v, j) => m | ((j >= 2 ? actual[j]! < v : actual[j]! > v) ? 1 << j : 0),
    0,
  );
  if (
    certificate.table[slot] !== mask ||
    digest(
      JSON.stringify(
        registry.network === "mainnet"
          ? { src: certificate.src, plan, table: certificate.table }
          : { src: certificate.src, profiles, table: certificate.table },
      ),
    ) !== certificate.root
  )
    throw Error("Policy certificate mismatch");
  return { slot, mask, bounds, actual, config: p };
}
export function sourceFor(
  d: Pick<Draft, "limits" | "profile">,
  src: string,
  registry: Registry = development,
) {
  const { certificate } = registry;
  if (digest(src) !== certificate.src) throw Error("Lean source mismatch");
  const { config: p, bounds, mask } = inspect(d, registry);
  return (
    src +
    "\n-- " +
    (p.address || "Pending mainnet registration") +
    "\n-- Profile and public limits. A zero mask authorizes these terms.\n" +
    "theorem thisDecision : risk ⟨" +
    [p.supply, p.fee, p.fee, p.permanent, p.cliff / 86400].join(", ") +
    "⟩ " +
    bounds.join(" ") +
    " = " +
    mask +
    " := by decide\n#print axioms thisDecision\n"
  );
}
export function encodeDraft(input: Draft) {
  const d = launchSchema.parse(input),
    a = enc(d.name),
    b = enc(d.symbol);
  const u = new Uint8Array(20 + a.length + b.length),
    v = new DataView(u.buffer);
  u.set([1, d.profile, ...d.limits]);
  v.setUint32(6, d.seconds, true);
  v.setBigUint64(10, BigInt(d.bounty), true);
  u.set([a.length, b.length], 18);
  u.set(a, 20);
  u.set(b, 20 + a.length);
  return u;
}
export function decodeRecord(
  id: string,
  u: Uint8Array,
  registry: Registry = development,
): Passport {
  const { certificate } = registry;
  const v = new DataView(u.buffer, u.byteOffset, u.length);
  const get = (n: number) => Number(v.getBigUint64(n, true)),
    txt = (n: number, len: number) => new TextDecoder().decode(u.slice(n, n + len));
  const key = (n: number) => base58.encode(u.slice(n, n + 32));
  if (
    u.length !== 224 ||
    txt(0, 8) !== "LAMOO_01" ||
    hex.encode(u.slice(192)) !== certificate.root ||
    !states[u[8]!] ||
    u[136]! > 32 ||
    u[137]! > 10
  )
    throw Error("Invalid Lamoo record");
  const d = launchSchema.parse({
    profile: u[9],
    limits: [...u.slice(10, 14)],
    name: txt(138, u[136]!),
    symbol: txt(170, u[137]!),
    seconds: get(24) - get(16),
    bounty: get(32),
  });
  const mask = inspect(d, registry).mask,
    phase = u[8]!,
    claim = u[15]! - 1;
  if (
    mask !== u[14] ||
    (phase >= 3 && mask) ||
    (phase === 2 && (claim < 0 || claim >= 4 || !(mask & (1 << claim))))
  )
    throw Error("Inconsistent evidence");
  return {
    ...d,
    id,
    phase,
    mask,
    opened: get(16),
    until: get(24),
    closed: get(184),
    owner: key(40),
    ...(phase === 2
      ? { claim, winner: key(72) }
      : phase === 3
        ? { mint: key(72), pool: key(104) }
        : {}),
  };
}
export function travel(i: number, seconds: number) {
  const p = profiles[i]!;
  if (!Number.isSafeInteger(seconds) || seconds < 0) throw Error("Invalid date");
  const period = p.frequency
    ? Math.min(p.periods, Math.max(0, Math.floor((seconds - p.cliff) / p.frequency)))
    : 0;
  const free = p.periods ? (period * (100 - p.permanent)) / p.periods : 100 - p.permanent;
  return { permanent: p.permanent, free, vesting: 100 - p.permanent - free, period };
}
export function counterexample(d: Draft, rule: number, registry: Registry = development) {
  const { profiles, certificate } = registry;
  const { mask, bounds, actual } = inspect(d, registry);
  if (!Number.isInteger(rule) || rule < 0 || rule >= 4 || !(mask & (1 << rule)))
    throw Error("This rule is satisfied");
  return {
    profile: profiles[d.profile]!.address,
    policy: certificate.root,
    rule,
    reason: ruleNames[rule],
    required: bounds[rule],
    observed: actual[rule],
  };
}
export const amount = (n: number | bigint) => Number(n) / 1e9;
export function units(value: string, precision: number) {
  if (!new RegExp("^(0|[1-9][0-9]{0,10})(\\.[0-9]{1," + precision + "})?$").test(value))
    throw Error("Enter a decimal amount with up to " + precision + " places");
  const [whole, part = ""] = value.split(".");
  const raw = BigInt(whole! + part.padEnd(precision, "0"));
  if (raw <= 0n) throw Error("Enter a positive amount");
  return raw;
}
export const short = (s: string) => s.slice(0, 5) + "…" + s.slice(-5);
export function display(n: number, i: number) {
  return i === 0
    ? n.toLocaleString("en")
    : i === 1
      ? n / 100 + "%"
      : i === 2
        ? n + "%"
        : n === Infinity
          ? "Forever"
          : n + " days";
}
