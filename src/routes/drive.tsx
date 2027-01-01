import { createFileRoute } from "@tanstack/react-router";
import { DrivingTest } from "@/components/lab/drive/DrivingTest";
export const Route = createFileRoute("/drive")({
  head: () => ({
    meta: [
      { title: "The Agent Driving Test · ???" },
      {
        name: "description",
        content:
          "Check an agent against spending limits, permissions and human instructions. Replay each decision in a sandbox.",
      },
    ],
  }),
  component: DrivingTest,
});
