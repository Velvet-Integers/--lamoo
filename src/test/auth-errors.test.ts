import { describe, expect, it } from "vitest";
import { authMessage } from "@/lib/lab/auth-errors";

describe("authMessage", () => {
  it("never shows the upstream message", () => {
    const raw = {
      message: "Unsupported provider at upstream service",
      code: "provider_disabled",
      status: 400,
    };
    for (const action of ["sign-in", "sign-up", "google"] as const) {
      const shown = authMessage(raw, action);
      expect(shown).not.toContain("upstream");
      expect(shown).not.toContain("provider");
    }
  });
  it("uses plain text for unknown error codes", () => {
    expect(authMessage({ code: "constructor" }, "google")).toMatch(/Google sign-in/);
  });
  it("tells a person with wrong details what to do", () => {
    expect(authMessage({ code: "invalid_credentials" }, "sign-in")).toBe(
      "That email and password do not match an account. Check both and try again.",
    );
  });
});
