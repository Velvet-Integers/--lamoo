import { describe, expect, it } from "vitest";
import { comparePeer, peerCode, MAX_PEER_CODE } from "@/lib/lab/daily-peer";

describe("Voluntary result comparison", () => {
  const variant = "subscription@1.20.12.8.period";
  it("accepts an explicit result for the same variation", () => {
    for (const level of [null, 1, 2, 3]) {
      const code = peerCode(variant, 2, level);
      expect(comparePeer(code, variant, 3)).toEqual({ pick: 2, confidence: level });
    }
  });
  it("requires the same settings to make a comparison", () => {
    expect(comparePeer(peerCode(variant, 0, 3), "other", 3)).toHaveProperty("error");
  });
  it("rejects unknown options, extra fields, unsafe lengths, mistyped numbers and unknown versions", () => {
    for (const raw of [
      "{}",
      "[[",
      " ".repeat(MAX_PEER_CODE + 1),
      ...[
        ["whn2", variant, 0, 2],
        ["whn1", variant, "2", 2],
        ["whn1", variant, -1, 2],
        ["whn1", variant, 3, 2],
        ["whn1", variant, 0, 4],
        ["whn1", variant, 2, 1, "other"],
        ["whn1", variant, 1.1, 2],
        ["whn1", variant, 0, -1],
      ].map((code) => JSON.stringify(code)),
    ]) {
      expect(comparePeer(raw, variant, 3)).toHaveProperty("error");
    }
  });
});
