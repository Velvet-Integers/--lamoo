import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const script = ["puzzles.js", "desk.js"]
  .map((name) => readFileSync("public/lean-check/" + name, "utf8"))
  .join("\n;\n");
const markup = readFileSync("public/lean-check/index.html", "utf8");
const receipt = readFileSync("public/sol2lean/native.json", "utf8");

async function openDesk(url: string) {
  const doc = new DOMParser().parseFromString(markup, "text/html");
  const requests: string[] = [];
  runInNewContext(script, {
    document: doc,
    URLSearchParams,
    URL,
    location: new URL(url, "https://lab.invalid"),
    crossOriginIsolated: true,
    sessionStorage,
    fetch: async () => new Response(receipt),
    Worker: class {
      constructor(url: string) {
        requests.push(url);
      }
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(requests).toEqual([]);
  return doc.querySelector<HTMLTextAreaElement>("#code")!.value;
}

describe("Browser proof desk", () => {
  it("prefills an allowlisted puzzle without starting a worker", async () => {
    const source = await openDesk("/lean-check/index.html?puzzle=sub&t=int&a=3&b=5&code=sorry");
    expect(source).toContain("(3 : Int) - 5 = -2");
    expect(source).not.toContain("sorry");
  });

  it("ignores arbitrary theorem text and waits for an explicit check", async () => {
    const source = await openDesk(
      "/lean-check/index.html?case=nope&code=theorem%20untrusted%20%3A%20False%20%3A%3D%20by%20sorry#untrusted",
    );
    expect(source).toContain("theorem checkHistory");
    expect(source).not.toContain("untrusted");
  });
});
