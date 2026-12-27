// Only these runtime assets are public. The Anchor sources and build directory stay private.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export function preparePortRuntime() {
  const root = join(process.cwd(), "tools/sol2lean");
  const py = dirname(createRequire(import.meta.url).resolve("pyodide"));
  const dest = join(process.cwd(), "public/sol2lean/runtime");
  mkdirSync(dest, { recursive: true });
  for (const file of [
    "pyodide.js",
    "pyodide.asm.js",
    "pyodide.asm.wasm",
    "pyodide-lock.json",
    "python_stdlib.zip",
  ]) {
    copyFileSync(join(py, file), join(dest, file));
  }
  for (const file of ["tools/s2l_gen.py", "gen/models/_anchor-idl-030.json", "LICENSE", "NOTICE"]) {
    copyFileSync(join(root, file), join(dest, file.split("/").pop()!));
  }
}
