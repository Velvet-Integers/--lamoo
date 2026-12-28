import { createFileRoute } from "@tanstack/react-router";
import { Connections } from "@/components/lab/Connections";
export const Route = createFileRoute("/connect")({
  head: () => ({ meta: [{ title: "Connect · ???" }] }),
  component: Connections,
});
