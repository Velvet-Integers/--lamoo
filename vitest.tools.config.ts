import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    // Preserve the embedded document stylesheet when Vite resolves .css?raw in tests.
    css: { include: [/embedded\.css/] },
    name: "Exports / Java + Rust",
    environment: "node",
    include: ["tools/**/*.test.ts"],
    testTimeout: 60000,
  },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
});
