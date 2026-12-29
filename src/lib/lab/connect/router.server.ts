import { z } from "zod";
import { actor, availability, digest, Failure, limited, operator, response } from "./guard.server";
import { benchmark, generate, release, replay, results, evidence, verify } from "./api.server";
import { appendReview, authorize, connections, publicSheet, sheet } from "./sheets.server";
import { contest } from "./models.server";
import { analytics, automate, dispatch, history, sendReview, signedSlack } from "./services.server";
import { browser } from "./browser.server";

export async function handle(req: Request, action: string): Promise<Response> {
  try {
    if (req.method === "GET") {
      if (action === "results") return response(await results());
      if (action === "status") {
        const user = req.headers.has("authorization")
          ? await actor(req)
          : await actor(req).catch(() => null);
        return response({ version: 1, operator: !!user?.operator, configured: availability() });
      }
      return response({ error: "No such read endpoint." }, 404);
    }
    if (action === "slack-action")
      return await signedSlack(req.headers, await limited(req, 100000));
    if (req.headers.get("sec-fetch-site") === "cross-site")
      throw new Failure("Use the same origin.", 403);
    if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
      throw new Failure("Expected application/json.", 415);
    const d = z.record(z.string(), z.unknown()).parse(JSON.parse(await limited(req)));
    if (action === "generate" && d["mode"] !== "blind") return response(generate(d));
    if (action === "public-sheet") return response(await publicSheet(d));
    if (action === "benchmark") return response(benchmark(d));
    if (action === "evidence") return response(await evidence(d));
    if (action === "verify" && d["job"] === undefined) return response(await verify(d));
    if (action === "replay" && d["job"] === undefined) return response(await replay(d));
    if (action === "release") {
      const r = release(d);
      return response({ ...r, sha256: await digest(r.html) });
    }
    const user = await actor(req);
    if (action === "connections") return response(await connections(user));
    if (action === "connect") return response(await authorize(d, user));
    if (action === "append-review") return response(await appendReview(d, user));
    if (action === "sheet") return response(await sheet(d, user));
    operator(user);
    switch (action) {
      case "generate":
      case "challenge":
      case "evolve":
        return response(await contest(d, action, req.signal));
      case "browser":
        return response(await browser(d));
      case "analytics":
        return response(await analytics(d));
      case "history":
        return response(await history(d));
      case "slack":
        return response(await sendReview(d));
      case "n8n":
        return response(await automate(d));
      case "verify":
      case "replay":
        if (d["job"] !== action) throw new Failure("Job does not match this endpoint.");
        return response(await dispatch(d), 202);
      default:
        throw new Failure("Unknown endpoint.", 404);
    }
  } catch (e) {
    if (e instanceof Failure) return response({ error: e.message }, e.status);
    if (e instanceof z.ZodError)
      return response(
        { error: "Check request field " + (e.issues[0]?.path.join(".") || "or format") + "." },
        400,
      );
    if (e instanceof SyntaxError) return response({ error: "Invalid JSON." }, 400);
    return response(
      { error: "Could not process the submission. Check its format and limits." },
      422,
    );
  }
}
