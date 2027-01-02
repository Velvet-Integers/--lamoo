import { createFileRoute } from "@tanstack/react-router";
import { base58, hex } from "@scure/base";
import { metadata } from "@/lib/lab/launch/metadata.server";
export const Route = createFileRoute("/api/launch-meta")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const raw = new URL(request.url).searchParams.get("id");
        if (!raw || !/^[a-f0-9]{64}$/.test(raw))
          return new Response("Invalid passport", { status: 400 });
        return metadata(base58.encode(hex.decode(raw)));
      },
    },
  },
});
