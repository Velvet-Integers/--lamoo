import { base64 } from "@scure/base";
import { env } from "../connect/guard.server";
import { FRAMES } from "../gallery";
import { decodeRecord } from "./policy";
import deployment from "./deployment.json";

// Fallback only ever requests the guard's launched records. A caller cannot
// supply RPC methods, account addresses, endpoints or headers to the provider.
type Account = { owner: string; data: [string, string] };
type Entry = { pubkey: string; account: Account };
type Lookup = { result?: { value: Account | null } };
type List = { result?: Entry[] };
let index: Promise<Map<string, Account>> | undefined;
let expires = 0;
async function request<T>(endpoint: string, method: string, params: unknown[]) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });
    if (!response.ok) throw Error("Unavailable");
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}
async function find(id: string) {
  const params = { encoding: "base64", commitment: "confirmed" };
  try {
    const value = await request<Lookup>("https://api.devnet.solana.com/", "getAccountInfo", [
      id,
      params,
    ]);
    if (value.result && "value" in value.result) return value.result.value;
  } catch {
    /* A shared public RPC can refuse cloud egress. */
  }
  const key = env("HELIUS_API_KEY");
  if (!key) throw Error("No fallback available");
  if (!index || Date.now() > expires) {
    expires = Date.now() + 30000;
    index = request<List>(
      "https://devnet.helius-rpc.com/?api-key=" + encodeURIComponent(key),
      "getProgramAccounts",
      [
        deployment.program,
        { ...params, filters: [{ dataSize: 224 }, { memcmp: { offset: 8, bytes: "4" } }] },
      ],
    ).then(({ result }) => {
      if (!Array.isArray(result)) throw Error("Unavailable");
      return new Map(result.map((entry) => [entry.pubkey, entry.account]));
    });
  }
  return (await index).get(id);
}
export async function metadata(id: string) {
  let a;
  try {
    a = await find(id);
  } catch {
    return new Response("Devnet lookup unavailable", {
      status: 503,
      headers: { "Retry-After": "30" },
    });
  }
  if (!a || a.owner !== deployment.program)
    return new Response("Unknown passport", { status: 404 });
  try {
    const p = decodeRecord(id, base64.decode(a.data[0]));
    if (p.phase !== 3) return new Response("No token launched", { status: 404 });
    const image = new URL(FRAMES[0]!.src, "https://lamoo.app").href;
    return Response.json(
      {
        name: p.name,
        symbol: p.symbol,
        description:
          "Lamoo devnet test token. See its public launch rules and evidence in the passport.",
        image,
        external_url: "https://lamoo.app/launch?passport=" + id,
        properties: { category: "image", files: [{ uri: image, type: "image/webp" }] },
      },
      { headers: { "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } },
    );
  } catch {
    return new Response("Invalid passport evidence", { status: 422 });
  }
}
