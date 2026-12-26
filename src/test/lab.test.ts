import { describe, expect, it } from "vitest";
import { datasetFromCsv, datasetFromJson, parseDelimited, toCsv } from "@/lib/lab/csv";
import { buildLocalSpecs } from "@/lib/lab/local-engine";
import { bindRows, normalizeSpec } from "@/lib/lab/normalize";
import { checkUrl, extract, isPrivateAddress, ReadError } from "@/lib/lab/page-reader.server";
import { buildDocument } from "@/lib/lab/sandbox";
import { estimateSaving, summarize } from "@/lib/lab/stats";
import type { Evidence, Spec, Trial } from "@/lib/lab/types";

const spec = (over: Partial<Spec>): Spec => ({
  title: "T",
  approach: "",
  pattern: "table",
  rowSource: "empty",
  fields: [],
  rows: [],
  titleField: "",
  groupBy: "",
  facets: [],
  inputs: [],
  outputs: [],
  criteria: [],
  template: "",
  ...over,
});
const evidence = (text: string): Evidence => ({
  kind: "paste",
  fetchedAt: "2026-01-01T00:00:00Z",
  scope: "",
  title: "",
  description: "",
  headings: [],
  links: [],
  text,
  bytes: text.length,
  truncated: false,
});

describe("page reader protections", () => {
  it("accepts only public https addresses", () => {
    expect(checkUrl("https://example.com/a").hostname).toBe("example.com");
    for (const bad of [
      "http://example.com",
      "https://localhost/x",
      "https://127.0.0.1/",
      "https://[::1]/",
      "https://user:pw@example.com",
      "https://example.com:8443/",
      "https://intranet",
      "https://printer.local/",
      "ftp://example.com",
      "https://0x7f.1/",
    ]) {
      expect(() => checkUrl(bad), bad).toThrow(ReadError);
    }
  });
  it("flags private and reserved addresses", () => {
    for (const ip of [
      "10.1.2.3",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fe80::1",
      "fd00::1",
      "::ffff:10.0.0.1",
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:2800:220:1:248:1893:25c8:1946"])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it("drops scripts and forms and keeps headings, links and text", () => {
    const html = `<html><head><title>Plans &amp; prices</title><script>steal()</script></head><body><h1>Plans</h1><p>Basic is 5 a month.</p><form action="/login"><input name="password"><button>Sign in</button></form><a href="/pro">Pro plan</a><a href="http://x.test/a">insecure</a><script>alert(1)</script></body></html>`;
    const out = extract(html, new URL("https://example.com/pricing"));
    expect(out.title).toBe("Plans & prices");
    expect(out.headings).toEqual(["Plans"]);
    expect(out.links).toEqual([{ text: "Pro plan", href: "https://example.com/pro" }]);
    expect(out.text).toContain("Basic is 5 a month.");
    expect(out.text).not.toMatch(/steal|alert|password|Sign in/);
  });
});

describe("data is preserved and never invented", () => {
  it("parses quoted CSV and keeps every row", () => {
    expect(parseDelimited('a,b\n"x, y","say ""hi"""\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
    const ds = datasetFromCsv("f.csv", "name,price\nA,1\nB,2\nC,3");
    expect(ds.columns).toEqual(["name", "price"]);
    expect(ds.rows).toHaveLength(3);
    expect(toCsv(ds.columns, ds.rows)).toBe("name,price\r\nA,1\r\nB,2\r\nC,3");
  });
  it("reads a JSON list of records", () => {
    const ds = datasetFromJson(
      "f.json",
      JSON.stringify({
        items: [
          { a: 1, b: "x" },
          { a: 2, c: true },
        ],
      }),
    );
    expect(ds.columns).toEqual(["a", "b", "c"]);
    expect(ds.rows).toEqual([
      ["1", "x", ""],
      ["2", "", "true"],
    ]);
  });
  it("binds dataset rows itself and ignores rows a model returns", () => {
    const ds = datasetFromCsv("f.csv", "name,price\nA,1\nB,2");
    const { spec: out } = normalizeSpec(
      spec({
        rowSource: "dataset",
        fields: [
          { key: "price", label: "Price", type: "number", options: [] },
          { key: "name", label: "Name", type: "text", options: [] },
        ],
        rows: [["999", "Invented"]],
      }),
      { dataset: ds },
    );
    expect(out.rows).toEqual([
      ["1", "A"],
      ["2", "B"],
    ]);
    expect(bindRows({ ...out, rows: [] }, ds).rows).toEqual([
      ["1", "A"],
      ["2", "B"],
    ]);
  });
  it("removes source cells that are not in the captured text", () => {
    const { spec: out } = normalizeSpec(
      spec({
        rowSource: "source",
        fields: [
          { key: "plan", label: "Plan", type: "text", options: [] },
          { key: "price", label: "Price", type: "text", options: [] },
        ],
        rows: [
          ["Basic", "5 a month"],
          ["Premium", "49 a month"],
          ["Ghost", "1"],
        ],
      }),
      { evidence: evidence("Basic is 5 a month. Premium is available.") },
    );
    expect(out.rows).toEqual([
      ["Basic", "5 a month"],
      ["Premium", ""],
    ]);
  });
  it("empties rows when there is no real source", () => {
    const { spec: out } = normalizeSpec(
      spec({
        rowSource: "source",
        fields: [{ key: "a", label: "A", type: "text", options: [] }],
        rows: [["made up"]],
      }),
      {},
    );
    expect(out.rows).toEqual([]);
    expect(out.rowSource).toBe("empty");
  });
  it("local mode returns three different patterns that keep all rows", () => {
    const ds = datasetFromCsv("f.csv", "task,status,hours\na,open,1\nb,done,2\nc,open,3\nd,done,4");
    const specs = buildLocalSpecs("triage", ds).map((s) => normalizeSpec(s, { dataset: ds }).spec);
    expect(new Set(specs.map((s) => s.pattern)).size).toBe(3);
    for (const s of specs) expect(s.rows).toHaveLength(4);
  });
});

describe("sandbox document", () => {
  it("blocks all network access and escapes embedded data", () => {
    const doc = buildDocument(spec({ title: "</script><script>alert(1)</script>" }));
    expect(doc).toContain("default-src 'none'");
    expect(doc).not.toContain("connect-src");
    expect(doc).not.toContain("</script><script>alert(1)");
    expect(doc.match(/<script>/g)).toHaveLength(2);
  });
});

describe("experiment arithmetic", () => {
  const t = (
    variant: string,
    seconds: number,
    completed: boolean,
    correct = 0,
    total = 0,
  ): Trial => ({
    id: `${variant}${seconds}`,
    at: "",
    variant,
    tester: "",
    completed,
    correct,
    total,
    seconds,
    timing: "manual",
    note: "",
  });
  const trials = [
    t("Baseline", 100, true, 8, 10),
    t("Baseline", 140, true, 9, 10),
    t("Baseline", 500, false),
    t("A", 60, true, 10, 10),
  ];
  it("summarises completion, accuracy and median of completed trials", () => {
    const b = summarize("Baseline", trials);
    expect(b.trials).toBe(3);
    expect(b.completionRate).toBeCloseTo(2 / 3);
    expect(b.accuracy).toBeCloseTo(0.85);
    expect(b.medianSeconds).toBe(120);
    expect(summarize("B", trials).medianSeconds).toBeUndefined();
  });
  it("estimates savings only from supplied numbers", () => {
    expect(estimateSaving(120, 60, 600, 30)).toEqual({ hours: 10, money: 300 });
    expect(estimateSaving(120, 60, 600, 0)).toEqual({ hours: 10, money: undefined });
    expect(estimateSaving(120, undefined, 600, 30)).toBeUndefined();
    expect(estimateSaving(120, 60, 0, 30)).toBeUndefined();
  });
});
