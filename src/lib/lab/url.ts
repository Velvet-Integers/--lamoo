/** Quick browser-side check before a URL is sent to the server, which enforces the real rules. */
export function checkUrlShape(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return "That is not a valid web address. It should start with https://";
  }
  if (u.protocol !== "https:") return "Only https addresses can be read.";
  if (u.username || u.password) return "Addresses that contain credentials are not accepted.";
  if (!u.hostname.includes(".")) return "Private and local addresses cannot be read.";
  return null;
}

export function fmtMs(ms: number | undefined): string {
  if (ms == null) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  return `${m} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export function fmtDate(iso: string): string {
  const d = new Date(iso);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
}

export function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}
