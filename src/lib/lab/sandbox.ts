import runtime from "./runtime.js?raw";
import type { Spec } from "./types";

import CSS from "../../styles/embedded.css?raw";

export type ReleaseStamp = {
  version: number;
  author: string;
  licence: string;
  at: string;
  includesData: boolean;
};

function safeJson(value: unknown): string {
  return JSON.stringify(value ?? null)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function esc(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
  );
}

/**
 * One document for both the in-app sandbox and the standalone export. The policy blocks every
 * network request, so a spec can never load third-party scripts or send data anywhere.
 */
export function buildDocument(spec: Spec, state?: unknown, release?: ReleaseStamp): string {
  const stamp = release
    ? `<div class="rel" data-release="${release.version}"><b>Release v${release.version}</b> · by ${esc(release.author)} · ${esc(release.at.slice(0, 10))} · ${release.includesData ? "includes the author's data" : "starts with blank data"}${release.licence.trim() ? `<p>${esc(release.licence.trim())}</p>` : ""}</div>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${esc(spec.title)}</title>
<style>${CSS}</style>
</head>
<body>
${stamp}<div id="app"></div>
<script>window.__SPEC__=${safeJson(spec)};window.__STATE__=${safeJson(state)};</script>
<script>${runtime.replace(/<\/script/gi, "<\\/script")}</script>
</body>
</html>`;
}
