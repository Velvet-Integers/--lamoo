import { base64 } from "@scure/base";
import { env } from "../connect/guard.server";
import { FRAMES } from "../gallery";
import { decodeRecord } from "./policy";
import { development, production, passportUrl, networks, type Network } from "./chain";

// Fallback only ever requests the guard's launched records. A caller cannot
// supply RPC methods, account addresses, endpoints or headers to the provider.
type Account = { owner: string; data: [string, string] };
type Entry = { pubkey: string; account: Account };
type Lookup = { result?: { value: Account | null } };
type List = { result?: Entry[] };
const indexes = new Map<Network, { expires: number; index: Promise<Map<string, Account>> }>();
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
async function find(id: string, network: Network, program: string) {
  const params = { encoding: "base64", commitment: "confirmed" };
  try {
    const value = await request<Lookup>(networks[network].url, "getAccountInfo", [id, params]);
    if (value.result && "value" in value.result) return value.result.value;
  } catch {
    /* A shared public RPC can refuse cloud egress. */
  }
  const key = env("HELIUS_API_KEY");
  if (!key) throw Error("No fallback available");
  let cached = indexes.get(network);
  if (!cached || Date.now() > cached.expires) {
    const index = request<List>(
      "https://" + network + ".helius-rpc.com/?api-key=" + encodeURIComponent(key),
      "getProgramAccounts",
      [program, { ...params, filters: [{ dataSize: 224 }, { memcmp: { offset: 8, bytes: "4" } }] }],
    ).then(({ result }) => {
      if (!Array.isArray(result)) throw Error("Unavailable");
      return new Map(result.map((entry) => [entry.pubkey, entry.account]));
    });
    cached = { index, expires: Date.now() + 30000 };
    indexes.set(network, cached);
  }
  return (await cached.index).get(id);
}
export async function metadata(id: string, network: Network = "devnet") {
  const registry = network === "devnet" ? development : production;
  const { deployment } = registry;
  let a;
  try {
    a = await find(id, network, deployment.program);
  } catch {
    return new Response(networks[network].label + " lookup unavailable", {
      status: 503,
      headers: { "Retry-After": "30" },
    });
  }
  if (!a || a.owner !== deployment.program)
    return new Response("Unknown passport", { status: 404 });
  try {
    const p = decodeRecord(id, base64.decode(a.data[0]), registry);
    if (p.phase !== 3) return new Response("No token launched", { status: 404 });
    const image = new URL(FRAMES[0]!.src, "https://lamoo.app").href;
    return Response.json(
      {
        name: p.name,
        symbol: p.symbol,
        description:
          (network === "devnet" ? "Lamoo devnet test token." : "Lamoo mainnet token.") +
          " See its public launch rules and evidence in the passport.",
        image,
        external_url: "https://lamoo.app" + passportUrl(network, id),
        properties: { category: "image", files: [{ uri: image, type: "image/webp" }] },
      },
      { headers: { "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } },
    );
  } catch {
    return new Response("Invalid passport evidence", { status: 422 });
  }
}

// Fixed mainnet-only index for RPC nodes that decline getProgramAccounts.
// Never proxy arbitrary queries or let an HTTP caller choose the program.
let mainnetIndex: { until: number; value: Promise<Entry[]> } | undefined;
export async function directoryResponse() {
  if (!mainnetIndex || mainnetIndex.until < Date.now()) {
    const get = async () => {
      const key = env("HELIUS_API_KEY");
      const providers = [
        "https://api.mainnet-beta.solana.com",
        ...(key ? ["https://mainnet.helius-rpc.com/?api-key=" + encodeURIComponent(key)] : []),
      ];
      for (const url of providers) {
        try {
          const { result } = await request<List>(url, "getProgramAccounts", [
            production.deployment.program,
            { encoding: "base64", commitment: "confirmed", filters: [{ dataSize: 224 }] },
          ]);
          if (Array.isArray(result))
            return result.filter(
              (v) =>
                v.account?.owner === production.deployment.program &&
                v.account?.data?.[1] === "base64" &&
                v.account.data[0].length === 300,
            );
        } catch {
          /* Try the next fixed provider. */
        }
      }
      throw Error("Directory unavailable");
    };
    mainnetIndex = { until: Date.now() + 15000, value: get() };
  }
  try {
    return Response.json(await mainnetIndex.value, {
      headers: { "Cache-Control": "public,max-age=10", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new Response("Directory unavailable", { status: 503, headers: { "Retry-After": "15" } });
  }
}
