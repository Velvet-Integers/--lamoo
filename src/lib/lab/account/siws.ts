import { ed25519 } from "@noble/curves/ed25519.js";
import { base58, base64 } from "@scure/base";

/**
 * Sign-In with Solana messages. The server writes every message; a wallet only signs the exact
 * text. Nothing here is a transaction: no funds move and no token approval is requested.
 */
export const INTENTS = [
  "sign-in",
  "migrate",
  "recovery-register",
  "recovery-accept",
  "recovery-revoke",
  "recover",
  "recover-new-primary",
] as const;
export type Intent = (typeof INTENTS)[number];
/** Intents whose message names a second wallet, so one proof cannot be reused for another pair. */
export const PAIRED: readonly Intent[] = [
  "recovery-register",
  "recovery-accept",
  "recover",
  "recover-new-primary",
];

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export function addressBytes(address: string): Uint8Array | null {
  if (typeof address !== "string" || !ADDRESS.test(address)) return null;
  try {
    const bytes = base58.decode(address);
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}
export const isAddress = (address: unknown): address is string =>
  typeof address === "string" && addressBytes(address) !== null;
export const shortAddress = (address: string) =>
  address.length > 12 ? `${address.slice(0, 4)}..${address.slice(-4)}` : address;

const SAFE =
  "This only proves you control this wallet. It is not a transaction, moves no funds and approves no tokens.";
export function statement(intent: Intent, subject?: string | null): string {
  switch (intent) {
    case "sign-in":
      return `Sign in to ???. ${SAFE}`;
    case "migrate":
      return `Move my existing ??? account to this wallet. ${SAFE}`;
    case "recovery-register":
      return `Register ${subject} as the recovery wallet of my ??? account. ${SAFE}`;
    case "recovery-accept":
      return `Act as the recovery wallet for the ??? account of ${subject}. ${SAFE}`;
    case "recovery-revoke":
      return `Remove the recovery wallet from my ??? account. ${SAFE}`;
    case "recover":
      return `Recover my ??? account and make ${subject} its new primary wallet. ${SAFE}`;
    case "recover-new-primary":
      return `Become the new primary wallet of the ??? account recovered by ${subject}. ${SAFE}`;
  }
}

export type MessageFields = {
  domain: string;
  address: string;
  statement: string;
  uri: string;
  chain: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  requestId: string;
};
export const CHAIN = "mainnet";

export function buildMessage(f: MessageFields): string {
  return [
    `${f.domain} wants you to sign in with your Solana account:`,
    f.address,
    "",
    f.statement,
    "",
    `URI: ${f.uri}`,
    "Version: 1",
    `Chain ID: ${f.chain}`,
    `Nonce: ${f.nonce}`,
    `Issued At: ${f.issuedAt}`,
    `Expiration Time: ${f.expiresAt}`,
    `Request ID: ${f.requestId}`,
  ].join("\n");
}

/** Reads a message back into its fields. Returns null unless rebuilding gives the same text. */
export function parseMessage(text: string): MessageFields | null {
  const lines = text.split("\n");
  if (lines.length !== 12 || lines[2] !== "" || lines[4] !== "" || lines[6] !== "Version: 1")
    return null;
  const head = lines[0]?.match(/^(\S+) wants you to sign in with your Solana account:$/);
  const field = (i: number, label: string) =>
    lines[i]?.startsWith(label + ": ") ? lines[i]!.slice(label.length + 2) : null;
  const uri = field(5, "URI"),
    chain = field(7, "Chain ID"),
    nonce = field(8, "Nonce"),
    issuedAt = field(9, "Issued At"),
    expiresAt = field(10, "Expiration Time"),
    requestId = field(11, "Request ID");
  if (
    !head?.[1] ||
    uri == null ||
    chain == null ||
    nonce == null ||
    issuedAt == null ||
    expiresAt == null ||
    requestId == null
  )
    return null;
  const f: MessageFields = {
    domain: head[1],
    address: lines[1] ?? "",
    statement: lines[3] ?? "",
    uri,
    chain,
    nonce,
    issuedAt,
    expiresAt,
    requestId,
  };
  return buildMessage(f) === text ? f : null;
}

export const requestId = (intent: Intent, subject?: string | null) =>
  subject ? `${intent}:${subject}` : intent;

export function verifySignature(message: string, signature: Uint8Array, address: string): boolean {
  const key = addressBytes(address);
  if (!key || signature.length !== 64) return false;
  try {
    return ed25519.verify(signature, new TextEncoder().encode(message), key);
  } catch {
    return false;
  }
}

export const encodeSignature = (signature: Uint8Array) => base64.encode(signature);
export function decodeSignature(text: unknown): Uint8Array | null {
  if (typeof text !== "string" || text.length > 120) return null;
  try {
    const bytes = base64.decode(text);
    return bytes.length === 64 ? bytes : null;
  } catch {
    return null;
  }
}
