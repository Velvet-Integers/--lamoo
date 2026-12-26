import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  // A portable Node server keeps the app and its reader on the same origin.
  nitro: { preset: "node-server" },
  tanstackStart: { server: { entry: "server" } },
});
