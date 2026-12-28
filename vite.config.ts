import { execFileSync } from "node:child_process";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { preparePortRuntime } from "./tools/sol2lean/runtime";

preparePortRuntime();
execFileSync(process.execPath, ["tools/experiments/prepare.mjs"], { stdio: "inherit" });

export default defineConfig({
  // The Node preset produces .output/server/index.mjs for npm start and the preview probe.
  nitro: { preset: "node-server" },
  // TanStack enters through src/server.ts so SSR failures reach the lab error page.
  tanstackStart: { server: { entry: "server" } },
});
