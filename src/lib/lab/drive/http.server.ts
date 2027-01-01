import { ids, inputSchema, preset, courses, actions, maxSteps } from "./course";
import { publicRun } from "./exam";
import { limited } from "../connect/guard.server";

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
// Stateless: no account, wallet, persistence, model access, network requests or payment credentials.
export async function handleDrive(req: Request) {
  if (req.method === "GET")
    return json({
      version: "drive/1",
      maxSteps,
      actions,
      courses: ids.map((id) => ({ title: courses[id].title, rules: preset(id) })),
    });
  if (req.method !== "POST") return json({ error: "Use GET or POST." }, 405);
  if (req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
    return json({ error: "Use application/json." }, 415);
  let body: string;
  try {
    body = await limited(req, 16384);
  } catch {
    return json({ error: "Request too large or interrupted." }, 413);
  }
  try {
    const input = inputSchema.parse(JSON.parse(body));
    return json({ version: "drive/1", ...publicRun(input.rules, input.actions) });
  } catch {
    return json(
      {
        error:
          "Invalid rules or sequence. Check the course, prices and six-action limit. Nothing may follow a completed attempt.",
      },
      400,
    );
  }
}
