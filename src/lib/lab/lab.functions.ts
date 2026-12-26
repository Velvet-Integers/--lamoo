import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ReadError, readPublicPage } from "./page-reader.server";
import type { Evidence } from "./types";

export type CaptureResult = { ok: true; evidence: Evidence } | { ok: false; error: string };

/** Reads one public https page on the server and returns the captured evidence. */
export const capturePage = createServerFn({ method: "POST" })
  .validator((d) => z.object({ url: z.string().min(8).max(2000) }).parse(d))
  .handler(async ({ data }): Promise<CaptureResult> => {
    try {
      return { ok: true, evidence: await readPublicPage(data.url) };
    } catch (e) {
      if (e instanceof ReadError) return { ok: false, error: e.message };
      console.error("capturePage failed", e);
      return {
        ok: false,
        error: "The page could not be read. Paste the page text or import a file instead.",
      };
    }
  });
