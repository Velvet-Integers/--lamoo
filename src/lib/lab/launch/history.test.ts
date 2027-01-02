import { describe, it, expect } from "vitest";
import { pendingReceipt, clearReceipt } from "./wallet";
import { plan } from "./chain";
import receipts from "../../../../tools/launch/receipts.json";
describe("Local transaction recovery", () => {
  it("retains the signature on the original network and clears only the matching receipt", () => {
    const signature = receipts[0]!.transactions.open;
    localStorage.setItem(
      "lamoo.tx.mainnet",
      JSON.stringify({
        network: "mainnet",
        signature,
        expiry: "50000",
        owner: plan.owner,
        record: plan.program,
        action: "Test",
      }),
    );
    expect(pendingReceipt("devnet")).toBeUndefined();
    expect(pendingReceipt("mainnet")?.signature).toBe(signature);
    clearReceipt("mainnet", "different");
    expect(pendingReceipt("mainnet")).toBeDefined();
    clearReceipt("mainnet", signature);
    expect(pendingReceipt("mainnet")).toBeUndefined();
  });
  it("discards malformed browser records", () => {
    localStorage.setItem("lamoo.tx.devnet", "{");
    expect(pendingReceipt("devnet")).toBeUndefined();
    localStorage.removeItem("lamoo.tx.devnet");
  });
});
