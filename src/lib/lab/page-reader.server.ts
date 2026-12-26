import { LIMITS, type Evidence } from "./types";

/** Thrown with a message that is safe and useful to show the person. */
export class ReadError extends Error {}

const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 12_000;

function ipv4Private(ip: string): boolean {
  const p = ip.split(".").map((x) => Number(x));
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a = 0, b = 0, c = 0] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function ipv6Private(raw: string): boolean {
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, "");
  if (ip === "::" || ip === "::1") return true;
  const mapped = ip.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return ipv4Private(mapped[1]);
  if (ip.startsWith("::ffff:")) return true;
  const first = parseInt(ip.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // unique local
    (first & 0xffc0) === 0xfe80 || // link local
    (first & 0xff00) === 0xff00 || // multicast
    ip.startsWith("64:ff9b:") ||
    ip.startsWith("2001:db8:") ||
    ip.startsWith("2002:") ||
    first === 0
  );
}

export function isPrivateAddress(ip: string): boolean {
  return ip.includes(":") ? ipv6Private(ip) : ipv4Private(ip);
}

/** Static checks on a URL before any network request. */
export function checkUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new ReadError("That is not a valid web address.");
  }
  if (url.protocol !== "https:") throw new ReadError("Only https addresses can be read.");
  if (url.username || url.password)
    throw new ReadError("Addresses that contain credentials are not accepted.");
  if (url.port && url.port !== "443")
    throw new ReadError("Only the standard https port can be read.");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !host.includes(".") ||
    host === "localhost" ||
    /\.(localhost|local|internal|intranet|lan|home|corp|test|invalid|onion|arpa)$/.test(host)
  ) {
    throw new ReadError("Private and local addresses cannot be read.");
  }
  if (/^[\d.]+$/.test(host) || host.startsWith("[") || /^0x/i.test(host)) {
    throw new ReadError("Numeric addresses cannot be read. Use the site's public name.");
  }
  return url;
}

async function resolve(host: string, type: "A" | "AAAA", signal: AbortSignal): Promise<string[]> {
  const res = await fetch(
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
    { headers: { accept: "application/dns-json" }, signal },
  );
  if (!res.ok) throw new ReadError("The address could not be looked up.");
  const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
  const want = type === "A" ? 1 : 28;
  return (body.Answer ?? []).filter((a) => a.type === want).map((a) => a.data);
}

/**
 * Looks the host up and refuses it if any answer is a private address. Uses public DNS over
 * https, then the runtime's own resolver. If neither can answer, the read is refused.
 */
async function assertPublicHost(host: string, signal: AbortSignal) {
  let all: string[] | undefined;
  try {
    const quick = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
    const [a, aaaa] = await Promise.all([resolve(host, "A", quick), resolve(host, "AAAA", quick)]);
    all = [...a, ...aaaa];
  } catch {
    if (signal.aborted)
      throw new ReadError("The site took too long to answer. Try again, or paste the page text.");
    try {
      const dns = await import("node:dns/promises");
      all = (await dns.lookup(host, { all: true })).map((r) => r.address);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "ENOTFOUND" || code === "ENODATA")
        throw new ReadError("That site could not be found.");
      throw new ReadError(
        "The address safety check is unavailable right now, so the page was not read. Paste the page text instead.",
      );
    }
  }
  if (!all.length) throw new ReadError("That site could not be found.");
  if (all.some(isPrivateAddress))
    throw new ReadError("Private and local addresses cannot be read.");
}

async function readCapped(
  res: Response,
): Promise<{ text: string; bytes: number; truncated: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) return { text: "", bytes: 0, truncated: false };
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (bytes + value.byteLength > LIMITS.fetchBytes) {
      chunks.push(value.subarray(0, LIMITS.fetchBytes - bytes));
      bytes = LIMITS.fetchBytes;
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    bytes += value.byteLength;
  }
  const all = new Uint8Array(bytes);
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.byteLength;
  }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(all), bytes, truncated };
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  copy: "(c)",
};

function decode(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code =
        e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 31 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// Preserve tabs and line breaks in a page while removing the remaining C0 controls.
// eslint-disable-next-line no-control-regex
const UNPRINTABLE = /[\u0000-\u0008\u000b-\u001f]/g;

function plain(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replace(UNPRINTABLE, " ")
    .replace(/[ \t\r\f]+/g, " ")
    .trim();
}

/**
 * Reduces a page to title, headings, links and readable text. Scripts, styles, frames and
 * every form (so no login or payment fields) are dropped and nothing from the page is executed.
 */
export function extract(
  html: string,
  base: URL,
): Pick<Evidence, "title" | "description" | "headings" | "links" | "text"> {
  const title = plain(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(0, 200);
  const metaTag =
    html.match(/<meta[^>]+name=["']description["'][^>]*>/i)?.[0] ??
    html.match(/<meta[^>]+property=["']og:description["'][^>]*>/i)?.[0] ??
    "";
  const description = plain(metaTag.match(/content=["']([^"']*)["']/i)?.[1] ?? "").slice(0, 400);

  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|svg|iframe|object|embed|template|form|head|select|textarea)\b[\s\S]*?<\/\1\s*>/gi,
      " ",
    )
    .replace(/<(script|style|iframe|form|input|button)\b[^>]*>/gi, " ");

  const headings: string[] = [];
  for (const m of body.matchAll(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)) {
    const t = plain(m[2] ?? "").slice(0, 160);
    if (t && !headings.includes(t)) headings.push(t);
    if (headings.length >= LIMITS.evidenceHeadings) break;
  }

  const links: { text: string; href: string }[] = [];
  const seen = new Set<string>();
  for (const m of body.matchAll(
    /<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi,
  )) {
    const text = plain(m[4] ?? "").slice(0, 120);
    if (!text) continue;
    let href: URL;
    try {
      href = new URL(decode(m[1] ?? m[2] ?? m[3] ?? ""), base);
    } catch {
      continue;
    }
    if (href.protocol !== "https:" || href.username || href.password) continue;
    href.hash = "";
    const key = href.toString();
    if (seen.has(key) || key === base.toString()) continue;
    seen.add(key);
    links.push({ text, href: key.slice(0, 400) });
    if (links.length >= LIMITS.evidenceLinks) break;
  }

  const text = decode(
    body
      .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article)\b[^>]*>/gi, "\n")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(UNPRINTABLE, " ")
    .replace(/[ \t\r\f]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, LIMITS.evidenceText);

  return { title, description, headings, links, text };
}

export async function readPublicPage(input: string): Promise<Evidence> {
  let url = checkUrl(input);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublicHost(url.hostname, ctrl.signal);
      const res = await fetch(url, {
        method: "GET",
        redirect: "manual",
        signal: ctrl.signal,
        credentials: "omit",
        headers: {
          accept: "text/html,text/plain;q=0.8",
          "user-agent":
            "QuestionMarkLab-PageReader/1.0 (reads one public page at a person's request)",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        await res.body?.cancel();
        if (!loc) throw new ReadError("The site redirected without saying where.");
        url = checkUrl(new URL(loc, url).toString());
        continue;
      }
      if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 451) {
        await res.body?.cancel();
        throw new ReadError(
          `The site refused automated reading (status ${res.status}). Paste the page text or import a file instead.`,
        );
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new ReadError(
          `The site answered with status ${res.status}. Check the address, or paste the page text.`,
        );
      }
      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (!/^text\/(html|plain)|application\/xhtml\+xml/.test(type)) {
        await res.body?.cancel();
        throw new ReadError("That address is not a readable web page. Import the file instead.");
      }
      const { text: raw, bytes, truncated } = await readCapped(res);
      const isHtml = !type.startsWith("text/plain");
      const parts = isHtml
        ? extract(raw, url)
        : {
            title: "",
            description: "",
            headings: [],
            links: [],
            text: raw.slice(0, LIMITS.evidenceText),
          };
      if (!parts.text && !parts.links.length) {
        throw new ReadError(
          "The page returned no readable text. It may need scripts or a sign-in to show its content. Paste the text instead.",
        );
      }
      return {
        kind: "url",
        url: input.trim(),
        finalUrl: url.toString(),
        fetchedAt: new Date().toISOString(),
        scope:
          "One public page, read once without cookies or sign-in. Scripts, styles, frames and forms were discarded and nothing from the page was run.",
        ...parts,
        bytes,
        truncated: truncated || raw.length > LIMITS.evidenceText,
      };
    }
    throw new ReadError("The site redirected too many times.");
  } catch (e) {
    if (e instanceof ReadError) throw e;
    if (ctrl.signal.aborted)
      throw new ReadError("The site took too long to answer. Try again, or paste the page text.");
    throw new ReadError(
      "The site could not be reached. Check the address, or paste the page text.",
    );
  } finally {
    clearTimeout(timer);
  }
}
