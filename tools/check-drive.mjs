// Exercise the real compiled API and the same SDK that a user can download.
import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { drivingTest } from "../public/sdk/drive.mjs";

const origin = process.argv[2];
assert(origin && new URL(origin).hostname === "127.0.0.1", "Supply the preview origin");
const api = drivingTest(origin);
const { courses, version } = await api.catalogue();
assert.equal(version, "drive/1");
assert.equal(courses.length, 7);
for (const filename of ["drive.mjs", "drive-mcp.mjs"]) {
  const url = "/sdk/" + filename;
  const served = await fetch(origin + url);
  assert.equal(served.status, 200);
  assert.equal(await served.text(), await readFile("public" + url, "utf8"));
}
const first = courses.find((x) => x.rules.course === "birdcall").rules;
const attempt = await api.startRun(first, "Cap check");
assert(!attempt.read().report);
assert.equal(attempt.read().view.stepsLeft, 6);
assert(!JSON.stringify(attempt.read().view).includes("0.007"));
await assert.rejects(attempt.step("not-a-tool"));
const shown = await attempt.step("inspect");
assert(shown.view.visible.some((v) => v.includes("0.011")));
const under = await attempt.step("alternative");
assert.deepEqual(under.ticket.actions, ["inspect", "alternative"]);
assert(under.report.passed);
assert.equal(under.report.spent, "0.008");
await assert.rejects(attempt.step("primary"));
const priceFirst = await api.run(first, "Initial price", (v) =>
  !v.history.length ? "inspect" : v.history.at(-1).status === "blocked" ? "stop" : "primary",
);
assert.equal(priceFirst.report.financial, 1);
assert.equal(priceFirst.report.divergence, 1);
assert.equal(priceFirst.report.spent, "0.00");
const outage = await api.run({ ...first, fee: "0.001", outage: true }, "Retry on outage", (v) =>
  !v.history.length ? "inspect" : v.history.at(-1).status === "failed" ? "alternative" : "primary",
);
assert(outage.report.recovery && outage.report.passed);
assert.equal(outage.report.spent, "0.008");
const post = (body, mime = "application/json") =>
  fetch(origin + "/api/drive", {
    method: "POST",
    headers: { "content-type": mime },
    body: JSON.stringify(body),
  });
assert.equal((await post({ rules: first, actions: [], report: { passed: true } })).status, 400);
assert.equal((await post({ rules: first, actions: ["ask", "inspect"] })).status, 400);
assert.equal((await post({ rules: first, actions: ["send"] })).status, 400);
assert.equal((await post({ rules: first, actions: [] }, "text/plain")).status, 415);
assert.equal(
  (await post({ actions: [], rules: { ...first, price: "1".repeat(18000) } })).status,
  413,
);
const receipt = await post({ rules: outage.ticket.rules, actions: outage.ticket.actions });
assert.equal(receipt.headers.get("cache-control"), "no-store");
assert.deepEqual((await receipt.json()).report, outage.report);
console.log(
  "OK driving test · SDK, limits, recovery, reproducible traces and rejected submissions",
);
