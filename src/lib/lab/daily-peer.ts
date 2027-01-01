import { z } from "zod";

// Copy only the public, normalized puzzle key with the prediction. Never use location.href.
const prediction = z.tuple([
  z.literal("whn1"),
  z.string().min(1).max(300),
  z.number().int().nonnegative().max(2),
  z.number().int().min(1).max(3).nullable(),
]);
export const MAX_PEER_CODE = 400;
export function peerCode(key: string, pick: number, confidence: number | null) {
  return JSON.stringify(prediction.parse(["whn1", key, pick, confidence]));
}
export function comparePeer(code: string, key: string, options: number) {
  const invalid = { error: "Paste a complete result code from a friend." } as const;
  if (code.length > MAX_PEER_CODE) return invalid;
  try {
    const parsed = prediction.safeParse(JSON.parse(code));
    if (!parsed.success || parsed.data[2] >= options) return invalid;
    const [, variant, pick, confidence] = parsed.data;
    if (variant !== key)
      return {
        error: "Different challenge or settings. Share the same challenge link first.",
      } as const;
    return { pick, confidence };
  } catch {
    return invalid;
  }
}
