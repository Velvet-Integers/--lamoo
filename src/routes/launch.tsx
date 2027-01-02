import { createFileRoute } from "@tanstack/react-router";
import { Launchpad } from "@/components/lab/launch/Launchpad";
export const Route = createFileRoute("/launch")({
  head: () => ({
    meta: [
      { title: "Lean 4 launchpad · ???" },
      {
        name: "description",
        content:
          "Check Solana mainnet deployment or try a launch on devnet. Verify supply, fees and liquidity terms before minting. Read the passport without a wallet.",
      },
    ],
  }),
  component: Launchpad,
});
