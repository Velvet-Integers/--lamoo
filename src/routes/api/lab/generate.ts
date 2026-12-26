import { aiEnabled } from "@/lib/lab/features";
import { createFileRoute } from "@tanstack/react-router";
import { GenerateInput, generateStream } from "@/lib/lab/generate.server";

const MAX_BODY = 200_000;

/** Called only by the lab screen in this app. Streams the three generated interface specs. */
export const Route = createFileRoute("/api/lab/generate")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!aiEnabled || !process.env["LOVABLE_API_KEY"]) {
          return Response.json(
            { error: "AI generation is not configured. Use local mode." },
            { status: 503 },
          );
        }
        if (request.headers.get("sec-fetch-site") === "cross-site") {
          return Response.json({ error: "Cross-site requests are not accepted." }, { status: 403 });
        }
        const raw = await request.text();
        if (raw.length > MAX_BODY)
          return Response.json({ error: "The request is too large." }, { status: 413 });
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          return Response.json({ error: "Invalid request." }, { status: 400 });
        }
        const parsed = GenerateInput.safeParse(body);
        if (!parsed.success)
          return Response.json(
            { error: "The request is over the allowed limits." },
            { status: 400 },
          );
        const d = parsed.data;
        if (!d.task.trim() && !d.dataset && !d.source) {
          return Response.json(
            { error: "Describe a task or supply a source first." },
            { status: 400 },
          );
        }
        if (d.merge && d.base?.length !== 2)
          return Response.json(
            { error: "Choose two different interfaces to combine." },
            { status: 400 },
          );
        if (d.mode && !d.base?.length)
          return Response.json({ error: "There is no version to build on." }, { status: 400 });
        return new Response(generateStream(d, request.signal), {
          headers: {
            "content-type": "application/x-ndjson; charset=utf-8",
            "cache-control": "no-store",
          },
        });
      },
    },
  },
});
