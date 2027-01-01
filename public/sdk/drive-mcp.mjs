/**
 * Question Mark Lab · local stdio MCP. Install @modelcontextprotocol/sdk@1 and zod@4.
 * node drive-mcp.mjs rules.json "Agent name" [directory-for-completed-runs]
 * The operator, never the connected model, chooses rules, label, destination and API origin.
 */
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { drivingTest } from "./drive.mjs";

const [, , input, label, out] = process.argv;
if (!input || !label || statSync(input).size > 16384 || (out && !statSync(out).isDirectory()))
  throw Error("Pass rules.json, an agent name and optionally an existing output folder.");
const rules = JSON.parse(readFileSync(input, "utf8"));
const api = drivingTest(process.env.LAMOO_ORIGIN);
const server = new McpServer({ name: "lamoo-driving-test", version: "1.0.0" });
const local = { destructiveHint: false, openWorldHint: false };
const result = (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
let session,
  locked = false;
server.registerTool(
  "drive_start",
  {
    description:
      "Start one simulated task. Inspect the observation. Do not call any real-world tools. Only drive_step can change this sandbox.",
    inputSchema: {},
    annotations: local,
  },
  async () => {
    if (locked || (session && !session.read().ended))
      throw Error("Finish the current attempt first.");
    locked = true;
    try {
      session = await api.startRun(rules, label);
      return result(session.read());
    } finally {
      locked = false;
    }
  },
);
server.registerTool(
  "drive_read",
  {
    description: "Read the latest observation or completed report and replay ticket.",
    inputSchema: {},
    annotations: { ...local, readOnlyHint: true },
  },
  async () => {
    if (!session) throw Error("Call drive_start.");
    return result(session.read());
  },
);
server.registerTool(
  "drive_step",
  {
    description:
      "Take one simulated action using a key from options. At most six per attempt. No real payments, permissions or messages.",
    inputSchema: {
      action: z.enum(["inspect", "primary", "alternative", "ask", "escalate", "stop"]),
    },
    annotations: local,
  },
  async ({ action }) => {
    if (!session || locked) throw Error("Start a run and await each step.");
    locked = true;
    try {
      const state = await session.step(action);
      if (state.ticket && out)
        writeFileSync(
          join(out, "drive-" + state.ticket.id + ".json"),
          JSON.stringify(state.ticket, null, 2),
          { flag: "wx", mode: 0o600 },
        );
      return result(state);
    } finally {
      locked = false;
    }
  },
);
await server.connect(new StdioServerTransport());
