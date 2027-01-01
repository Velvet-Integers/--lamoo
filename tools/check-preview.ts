// Exercise the production server as a new visitor on a private loopback port.
import { strict as assert } from "node:assert";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const host = "127.0.0.1";
const reserved = createServer();
reserved.listen(0, host);
await once(reserved, "listening");
const address = reserved.address();
assert(address && typeof address !== "string");
const { port } = address;
await new Promise<void>((resolve, reject) => reserved.close((e) => (e ? reject(e) : resolve())));
const base = "http://" + host + ":" + port;
const apiKey = crypto.randomUUID();
const child = spawn(process.execPath, [".output/server/index.mjs"], {
  env: {
    ...process.env,
    HOST: host,
    PORT: String(port),
    NITRO_HOST: host,
    NITRO_PORT: String(port),
    LOVABLE_API_KEY: "",
    LAB_API_KEY: apiKey,
    Claude: "",
    Helius: "",
    Nango: "",
    BrowserBase: "",
    ANTHROPIC_API_KEY: "",
    BROWSERBASE_API_KEY: "",
    BROWSERBASE_PROJECT_ID: "",
    HELIUS_API_KEY: "",
    NANGO_SECRET_KEY: "",
    POSTHOG_REGION: "",
    POSTHOG_PROJECT_ID: "",
    POSTHOG_PERSONAL_API_KEY: "",
    GITHUB_ACTIONS_TOKEN: "",
  },
  stdio: "inherit",
});
try {
  for (let n = 0; ; n++) {
    assert.equal(child.exitCode, null, "Server exited before it was ready");
    try {
      const res = await fetch(base, { signal: AbortSignal.timeout(4000) });
      await res.arrayBuffer();
      assert.equal(res.status, 200);
      break;
    } catch (error) {
      if (n >= 50 || !(error instanceof TypeError)) throw error;
      await delay(150);
    }
  }
  for (const path of [
    "/",
    "/daily",
    "/drive",
    "/connect",
    "/gallery",
    "/auth",
    "/enterprise",
    "/work",
    "/sol2lean",
  ]) {
    const result = await fetch(base + path, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    assert.equal(result.status, 200, path);
    const html = await result.text();
    assert.match(html, /<title[^>]*>[^<]*\?\?\?/i, path);
    if (path === "/drive") {
      assert.match(html, /Agent Driving Test/i);
    }
    if (path === "/daily") {
      assert.match(html, /what happens next/i, "The public challenge must open for a guest");
    }
    if (path === "/") {
      assert.match(html, /href="\/daily(?:[?][^"]*)?"/, "The home page must link to the challenge");
      assert(html.includes('href="/drive"'), "Missing driving test entry");
      const css = html.match(/href="(\/assets\/[^"]+\.css)"/)?.[1];
      assert(css, "Missing compiled stylesheet");
      const sheet = await fetch(base + css);
      assert.equal(sheet.status, 200);
      assert.match(await sheet.text(), /@font-face/);
    }
    console.log("OK", path);
  }
  for (const row of (await readFile("docs/gallery-inventory.csv", "utf8"))
    .trim()
    .split(/\r?\n/)
    .slice(1)) {
    const [file] = row.split(",");
    assert(file && /^[\w-]+\.webp$/.test(file));
    const path = "/frames/" + file;
    const image = await fetch(base + path);
    assert.equal(image.status, 200, path);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), await readFile("public" + path));
  }
  console.log("OK all five original frames");
  const ai = await fetch(base + "/api/lab/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(ai.status, 503, "Unconfigured AI endpoint should be unavailable");
  assert.match(await ai.text(), /local mode/i);
  console.log("OK unconfigured AI endpoint");
  execFileSync(process.execPath, ["tools/check-drive.mjs", base], { stdio: "inherit" });
  execFileSync(process.execPath, ["tools/check-api.mjs", base], {
    stdio: "inherit",
    env: { ...process.env, LAB_API_KEY: apiKey },
  });
} finally {
  if (child.exitCode === null) {
    const closed = once(child, "exit");
    child.kill("SIGTERM");
    const timeout = setTimeout(() => child.kill("SIGKILL"), 4000);
    await closed;
    clearTimeout(timeout);
  }
}
