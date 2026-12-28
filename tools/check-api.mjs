import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Lab } from "../public/sdk/lamoo.mjs";

const baseUrl = process.argv[2];
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl)) throw new Error("Use the preview server.");
const apiKey = process.env["LAB_API_KEY"];
const client = new Lab({ baseUrl });
const operator = new Lab({ baseUrl, apiKey });
const task = "Review the gallery inventory";
const csv = await readFile("docs/gallery-inventory.csv", "utf8");
assert.equal((await client.status()).operator, false);
assert.equal((await operator.status()).operator, true);
assert.equal(JSON.stringify(operator).includes(apiKey), false);
const code = (status) => (e) => e.status === status;
await assert.rejects(new Lab({ baseUrl, apiKey: crypto.randomUUID() }).status(), code(401));
const at = new Date().toISOString(),
  t0 = performance.now();
const { specs } = await client.generate({ task, csv });
assert.equal(specs.length, 3);
const seconds = (performance.now() - t0) / 1000;
const { variants } = await client.benchmark({
  trials: [
    {
      id: crypto.randomUUID(),
      at,
      variant: "local",
      tester: "Node",
      completed: true,
      correct: specs.length,
      total: 3,
      seconds,
      timing: "stopwatch",
      note: "Local generation latency",
    },
  ],
});
assert.equal(variants[0].medianSeconds, seconds);
const { html } = await client.release({ spec: specs[0], author: "???", includeData: true });
assert(html.includes("question-cow.webp"));
const claims = await client.evidence({ files: { "release.html": html } });
assert.equal((await client.verify(claims)).valid, true);
const { history } = await client.results();
assert.equal(
  (await client.replay({ signature: history.signature })).history.signature,
  history.signature,
);
await assert.rejects(client.generate({ task, mode: "blind" }), code(401));
await assert.rejects(operator.generate({ task, mode: "blind" }), code(503));
const base = [{ ...specs[0], rows: [] }];
await assert.rejects(operator.challenge({ task, base }), code(503));
await assert.rejects(
  operator.evolve({ task, base, instruction: "Focus on file size." }),
  code(503),
);
await assert.rejects(operator.browser({ confirm: true, specs }), code(503));
await assert.rejects(operator.connections(), code(503));
await assert.rejects(
  operator.replay({ job: "replay", signature: history.signature, confirm: true }),
  code(503),
);
await assert.rejects(operator.analytics({ start: "generate", finish: "release" }), code(503));
await assert.rejects(
  operator.history({ address: "msigmtwzgXJHj2ext4XJjCDmpbcMuufFb5cHuwg6Xdt" }),
  code(503),
);
const sdk = await fetch(baseUrl + "/sdk/lamoo.mjs");
assert.equal(sdk.status, 200);
assert.equal(await sdk.text(), await readFile("public/sdk/lamoo.mjs", "utf8"));
console.log(
  "OK SDK, archived replay, measured benchmark, release, evidence and missing-provider controls",
);
