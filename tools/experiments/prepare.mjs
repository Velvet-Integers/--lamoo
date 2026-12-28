// Mirror only digest-checked runtimes. Store compressed slices under the static host's file limit.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, existsSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
const base = "https://lean.cau.li/lean-wasm/";
const paper = "https://david-engelmann.github.io/paperproof/playground/";
const rev = "?v=62b6a2291302d4bbeace37642a066b7510d0145c-editor1";
const root = join(process.cwd(), "public", "proof-assets");
const list = [
  [
    "lean.js",
    base + "lean.js" + rev,
    "30ae0b6a2febc60c7c3e0aaa742a6ddd1b2a094ea5aa97c5bff09f00070edab3",
  ],
  [
    "lean.wasm",
    base + "lean.wasm" + rev,
    "48bc0308549841323723743f412d8f5006834758830a4205470e0165734235b5",
  ],
  [
    "init.snap",
    base + "snapshots/init.snap" + rev,
    "4477f14b798098e4391fb8f52314b39a74e14aab7f8b2415ee17c5e8af619310",
  ],
  [
    "paperproof_playground.js",
    paper + "paperproof_playground.js",
    "1999e769551d63c88bccaa7442f0a39e974585bbc9ddc62e852fa53366ba5828",
  ],
  [
    "paperproof_playground_bg.wasm",
    paper + "paperproof_playground_bg.wasm",
    "6748c194bd6605bad1f3b4a7999507c2f95240ead0e544d28b95fc256a5e8089",
  ],
];
const digest = (b) => createHash("sha256").update(b).digest("hex");
const temp = mkdtempSync(join(tmpdir(), "lab-build-"));
mkdirSync(root, { recursive: true });
try {
  for (const [name, url, hash] of list) {
    const manifest = join(root, hash + ".json");
    if (
      existsSync(manifest) &&
      JSON.parse(readFileSync(manifest, "utf8")).every(
        (x) => existsSync(join(root, x)) && digest(readFileSync(join(root, x))) === x.slice(0, 64),
      )
    )
      continue;
    const file = join(process.env.PROOF_ASSET_DIR || temp, name);
    if (!existsSync(file)) {
      try {
        execFileSync(
          "curl",
          ["-fsSL", "--retry", "3", "--proto", "=https", "--max-time", "200", url, "-o", file],
          { stdio: "inherit" },
        );
      } catch {
        const r = await fetch(url);
        if (!r.ok) throw Error("Asset unavailable: " + name);
        writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      }
    }
    const data = readFileSync(file);
    if (digest(data) !== hash) throw Error("Unrecognised runtime digest: " + name);
    const parts = [];
    const packed = gzipSync(data, { level: 5 }),
      size = 6 * 1024 * 1024;
    for (let i = 0; i < packed.length; i += size) {
      const part = packed.subarray(i, i + size),
        path = digest(part) + ".part";
      writeFileSync(join(root, path), part);
      parts.push(path);
    }
    writeFileSync(manifest, JSON.stringify(parts));
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
