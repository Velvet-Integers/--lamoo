import { createFileRoute } from "@tanstack/react-router";
import { handle } from "@/lib/lab/account/router.server";
export const Route = createFileRoute("/api/account/$action")({
  server: {
    handlers: {
      GET: ({ request, params }) => handle(request, params.action),
      POST: ({ request, params }) => handle(request, params.action),
    },
  },
});
