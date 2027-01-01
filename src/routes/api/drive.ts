import { createFileRoute } from "@tanstack/react-router";
import { handleDrive } from "@/lib/lab/drive/http.server";
export const Route = createFileRoute("/api/drive")({
  server: {
    handlers: {
      GET: ({ request }) => handleDrive(request),
      POST: ({ request }) => handleDrive(request),
    },
  },
});
