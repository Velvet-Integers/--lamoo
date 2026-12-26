import type { Evidence } from "./types";

export const ORIGINAL_SCOPE = "Text and links captured from one public page";

/** Splits captured text into blocks and finds where each captured heading sits in it. */
export function outlineOf(source: Pick<Evidence, "text" | "headings">): {
  blocks: string[];
  at: Map<number, number>;
  missing: string[];
} {
  const blocks = source.text
    .split("\n")
    .map((b) => b.trim())
    .filter(Boolean);
  const at = new Map<number, number>();
  const used = new Set<number>();
  const missing: string[] = [];
  let from = 0;
  source.headings.forEach((h, hi) => {
    const want = h.trim().toLowerCase();
    let i = blocks.findIndex((b, k) => k >= from && !used.has(k) && b.toLowerCase() === want);
    if (i < 0) i = blocks.findIndex((b, k) => !used.has(k) && b.toLowerCase() === want);
    if (i < 0) return void missing.push(h);
    used.add(i);
    at.set(i, hi);
    from = i + 1;
  });
  return { blocks, at, missing };
}

export const safeLinks = (links: Evidence["links"]) =>
  links.filter((l) => /^https?:\/\//i.test(l.href));
