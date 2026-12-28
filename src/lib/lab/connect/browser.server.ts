import { z } from "zod";
import { Failure, env, secret, remote, external, jsonHeaders } from "./guard.server";
import { inspectAll, inspectFrame } from "./probe";
import { SpecSchema, type Spec } from "../types";
const report = z.object({
  width: z.number(),
  variant: z.string(),
  renderMs: z.number(),
  tests: z.array(
    z.object({
      name: z.string(),
      pass: z.boolean(),
      detail: z.string(),
      status: z.enum(["pass", "fail", "skip"]),
    }),
  ),
});
export async function probeCDP(endpoint: string, specs: Spec[]) {
  const socket = new WebSocket(endpoint);
  const err = () => new Failure("Browser session could not complete the checks.", 502);
  let id = 0;
  const waiting = new Map<number, { finish: (r: unknown) => void; fail: () => void }>();
  function call(method: string, params: object, sessionId?: string) {
    const seq = ++id;
    return new Promise<unknown>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer);
        waiting.delete(seq);
        reject(err());
      };
      const timer = setTimeout(fail, 15000);
      waiting.set(seq, {
        finish: (r) => {
          clearTimeout(timer);
          waiting.delete(seq);
          resolve(r);
        },
        fail,
      });
      try {
        socket.send(JSON.stringify({ id: seq, method, params, sessionId }));
      } catch {
        fail();
      }
    });
  }
  socket.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg.error) waiting.get(msg.id)?.fail();
      else waiting.get(msg.id)?.finish(msg.result);
    } catch {
      for (const item of waiting.values()) item.fail();
    }
  };
  socket.onclose = () => {
    for (const item of waiting.values()) item.fail();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(err()), 10000);
      socket.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      socket.onerror = () => {
        clearTimeout(timer);
        reject(err());
      };
    });
    const { targetId } = z
      .object({ targetId: z.string() })
      .parse(await call("Target.createTarget", { url: "about:blank" }));
    const { sessionId } = z
      .object({ sessionId: z.string() })
      .parse(await call("Target.attachToTarget", { targetId, flatten: true }));
    return await inspectAll(specs, async (html, width, variant) => {
      const expression =
        "(" +
        inspectFrame.toString() +
        ")(" +
        [html, width, variant].map((x) => JSON.stringify(x)).join(",") +
        ")";
      const data = await call(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      const checked = z.object({ result: z.object({ value: report }) }).safeParse(data);
      if (!checked.success) throw err();
      return checked.data.result.value;
    });
  } finally {
    socket.close();
  }
}
export async function browser(raw: unknown) {
  const { specs } = z
    .object({ specs: z.array(SpecSchema).min(1).max(3), confirm: z.literal(true) })
    .parse(raw);
  const url = "https://api.browserbase.com/v1/sessions";
  const projectId = env("BROWSERBASE_PROJECT_ID") || undefined;
  const headers = { ...jsonHeaders, "X-BB-API-Key": secret("BROWSERBASE_API_KEY") };
  const {
    id,
    connectUrl,
    projectId: sessionProject,
  } = await remote(
    "Browserbase",
    url,
    z.object({
      id: z.string().uuid(),
      connectUrl: z.string().url(),
      projectId: z.string().optional(),
    }),
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        projectId,
        timeout: 90,
        browserSettings: { recordSession: false, logSession: false },
      }),
    },
  );
  try {
    const u = new URL(connectUrl);
    if (u.protocol !== "wss:" || !u.hostname.endsWith(".browserbase.com"))
      throw new Failure("Invalid browser endpoint.", 502);
    return await probeCDP(connectUrl, specs);
  } finally {
    await external(
      "Browserbase",
      url + "/" + id,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ projectId: sessionProject || projectId, status: "REQUEST_RELEASE" }),
      },
      5000,
    ).catch(() => undefined);
  }
}
