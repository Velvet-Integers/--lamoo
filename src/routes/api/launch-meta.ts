import { createFileRoute } from "@tanstack/react-router";
import { base58, hex } from "@scure/base";
import { requestedNetwork } from "@/lib/lab/launch/chain";
import { metadata, directoryResponse } from "@/lib/lab/launch/metadata.server";
export const Route = createFileRoute("/api/launch-meta")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        let network;
        try {
          network = requestedNetwork(url.search);
        } catch {
          return new Response("Invalid network", { status: 400 });
        }
        if (
          network === "mainnet" &&
          url.searchParams.get("directory") === "1" &&
          url.searchParams.size === 2
        )
          return directoryResponse();
        const raw = url.searchParams.get("id");
        if (url.searchParams.getAll("id").length !== 1 || !raw || !/^[a-f0-9]{64}$/.test(raw))
          return new Response("Invalid passport", { status: 400 });
        return metadata(base58.encode(hex.decode(raw)), network);
      },
    },
  },
});
