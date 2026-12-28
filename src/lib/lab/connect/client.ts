import { supabase } from "@/integrations/supabase/client";
import { SpecSchema, type Dataset } from "../types";
import { z } from "zod";
export type Configured = Record<
  | "openai"
  | "claude"
  | "gemini"
  | "browserbase"
  | "helius"
  | "nango"
  | "posthog"
  | "slack"
  | "n8n"
  | "dispatch",
  boolean
>;
export type Access = { configured: Configured; operator: boolean };
export async function api<T>(
  action: string,
  body?: unknown,
  signal?: AbortSignal,
  onDispatch?: () => void,
): Promise<T> {
  const auth = import.meta.env["VITE_SUPABASE_URL"]
    ? (await supabase.auth.getSession()).data.session?.access_token
    : null;
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  onDispatch?.();
  const r = await fetch("/v1/" + action, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: "Bearer " + auth } : {}),
    },
    cache: "no-store",
    redirect: "error",
    ...(signal ? { signal } : {}),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const value = await r.json().catch(() => null);
  if (!r.ok || !value) throw new Error(value?.error || "Connection failed (" + r.status + ").");
  return value as T;
}
const trial = z.object({
  specs: z.array(SpecSchema).length(3),
  providers: z.array(z.string().max(160)).length(3),
  ms: z.number().nonnegative(),
});
export async function requestBlind(
  task: string,
  dataset: Dataset | undefined,
  signal: AbortSignal,
  send: () => void,
) {
  const result = trial.parse(
    await api(
      "generate",
      {
        mode: "blind",
        task,
        ...(dataset
          ? {
              dataset: {
                name: "table",
                columns: dataset.columns.map((s) => s.slice(0, 60)),
                sample: [],
                totalRows: dataset.totalRows,
              },
            }
          : {}),
      },
      signal,
      send,
    ),
  );
  return { ...result, model: "Blind trial", unmet: undefined };
}
