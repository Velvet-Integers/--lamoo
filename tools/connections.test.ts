import { readFileSync } from "node:fs";
import { it, expect, describe, vi } from "vitest";
import { handle } from "@/lib/lab/connect/router.server";
import { generate } from "@/lib/lab/connect/api.server";
import { probeCDP } from "@/lib/lab/connect/browser.server";
import { fromRows, range } from "@/lib/lab/connect/sheets.server";
import { parseDelimited } from "@/lib/lab/csv";
import { digest, env, availability } from "@/lib/lab/connect/guard.server";
import { tally } from "@/lib/lab/types";
const csv = readFileSync("docs/gallery-inventory.csv", "utf8");
const capture = JSON.parse(readFileSync("public/experiments/latest.json", "utf8"));
const task = "Review the lab's gallery frames";
function request(action: string, data?: unknown, headers: Record<string, string> = {}) {
  const method = data === undefined ? "GET" : "POST";
  return handle(
    new Request("http://localhost/v1/" + action, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    }),
    action,
  );
}
describe("Provider configuration", () => {
  it.each([
    ["ANTHROPIC_API_KEY", "Claude", "claude"],
    ["BROWSERBASE_API_KEY", "BrowserBase", "browserbase"],
    ["NANGO_SECRET_KEY", "Nango", "nango"],
    ["HELIUS_API_KEY", "Helius", "helius"],
  ] as const)(
    "resolves %s with canonical precedence and never returns the value",
    async (key, alias, service) => {
      const original = crypto.randomUUID();
      const replacement = crypto.randomUUID();
      try {
        vi.stubEnv(key, undefined);
        vi.stubEnv(alias, undefined);
        vi.stubEnv("BROWSERBASE_PROJECT_ID", undefined);
        expect(availability()[service]).toBe(false);
        vi.stubEnv(alias, original);
        expect(availability()[service]).toBe(true);
        expect(env(key)).toBe(original);
        vi.stubEnv(key, replacement);
        expect(env(key)).toBe(replacement);
        const value = await (await request("status")).text();
        expect(value).not.toContain(original);
        expect(value).not.toContain(replacement);
        expect(JSON.parse(value).operator).toBe(false);
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});

describe("Lab API", () => {
  it("generates real gallery views and releases only explicitly requested rows", async () => {
    const response = await request("generate", { task, csv });
    expect(response.status).toBe(200);
    const { specs } = await response.json();
    expect(specs).toHaveLength(3);
    expect(specs[0].rows[0][0]).toBe("question-cow.webp");
    for (const includeData of [false, true]) {
      const r = await request("release", { spec: specs[0], author: "???", includeData });
      const d = await r.json();
      expect(d.sha256).toBe(await digest(d.html));
      expect(d.html.includes("question-cow.webp")).toBe(includeData);
      expect(d.html).toContain("default-src 'none'");
      const css = readFileSync("src/styles/embedded.css", "utf8");
      expect(css.trim().length).toBeGreaterThan(0);
      expect(d.html).toContain("<style>" + css + "</style>");
    }
  });
  it("validates the published Agave capture and refuses edited files", async () => {
    const d = await (await request("results")).json();
    expect(d.observations).toHaveLength(5);
    const signature = d.history.signature;
    expect((await request("replay", { signature })).status).toBe(200);
    expect((await request("replay", { signature, bundle: capture })).status).toBe(200);
    const t = structuredClone(capture);
    t.files["case-0.json"] += " ";
    expect((await request("replay", { signature, bundle: t })).status).toBe(422);
  });
  it("creates portable claims and catches omitted and changed bytes", async () => {
    const e = await (await request("evidence", { files: capture.files })).json();
    expect((await (await request("verify", e)).json()).valid).toBe(true);
    const changed = structuredClone(e);
    changed.files["run.json"] += "\n";
    expect((await (await request("verify", changed)).json()).valid).toBe(false);
    delete e.files["history.json"];
    expect((await (await request("verify", e)).json()).valid).toBe(false);
  });
  it("requires a matching format and complete trial data", async () => {
    expect((await request("generate", { task, mode: "unknown" })).status).toBe(400);
    expect((await request("benchmark", { trials: [] })).status).toBe(400);
    expect((await request("generate", { task }, { "content-type": "text/plain" })).status).toBe(
      415,
    );
    expect((await request("generate", { task }, { "sec-fetch-site": "cross-site" })).status).toBe(
      403,
    );
    expect((await request("generate", { task: "x".repeat(2000010) })).status).toBe(413);
  });
  it("keeps credentials out of the public setup report", async () => {
    const r = await request("status");
    const data = await r.json();
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(data.operator).toBe(false);
    expect(Object.values(data.configured).every((t) => typeof t === "boolean")).toBe(true);
  });
  it.each([
    "sheet",
    "append-review",
    "connections",
    "connect",
    "browser",
    "history",
    "slack",
    "n8n",
    "analytics",
    "generate",
    "challenge",
    "evolve",
    "verify",
    "replay",
  ])("gates %s before provider use", async (action) => {
    expect((await request(action, { mode: "blind", job: action })).status).toBe(401);
  });
  it("rejects unsigned Slack callback requests", async () => {
    expect((await request("slack-action", {})).status).toBe(401);
  });
  it("enforces row and column limits for sheet ranges", () => {
    expect(range.parse("A1:AD501")).toBe("A1:AD501");
    for (const r of ["A1:AE501", "A1:AD502", "C3:A1", "A1", "A0:D2", "A1:Z99999999999"])
      expect(range.safeParse(r).success).toBe(false);
    const ds = fromRows("gallery", parseDelimited(csv));
    expect(ds.rows[0]?.[0]).toBe("question-cow.webp");
    expect(ds.columns).toHaveLength(3);
  });
});
const cdp = process.env["LAB_TEST_CDP"];
if (cdp)
  it("opens the generated pages in an isolated, real Chrome tab", async () => {
    if (!cdp.startsWith("ws://127.0.0.1:")) throw Error("Only loopback Chrome is allowed in tests");
    const reports = await probeCDP(cdp, generate({ task, csv }).specs);
    expect(reports).toHaveLength(6);
    for (const r of reports) {
      expect(tally(r.tests).ran).toBeGreaterThan(2);
      expect(r.tests.filter((t) => t.status === "fail")).toEqual([]);
      expect(r.tests.find((t) => t.name === "Page fits viewport")?.pass).toBe(true);
      expect(r.tests.find((t) => t.name === "Control responds")?.pass).toBe(true);
    }
  });
