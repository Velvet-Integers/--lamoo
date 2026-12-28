import { createFileRoute } from "@tanstack/react-router";
import { handle } from "@/lib/lab/connect/router.server";
export const Route = createFileRoute("/v1/$action")({
  server: {
    handlers: {
      GET: ({ request, params }) => handle(request, params.action),
      POST: ({ request, params }) => handle(request, params.action),
    },
  },
});
