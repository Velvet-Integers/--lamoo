import { observer, events, type Metric } from "@/lib/lab/studio";
import { useEffect, useMemo, useRef } from "react";
import { buildDocument } from "@/lib/lab/sandbox";
import type { Spec, TestResult } from "@/lib/lab/types";

type Props = {
  spec: Spec;
  /** Read once when the frame is created. */
  initialState?: unknown;
  title: string;
  hidden?: boolean;
  compact?: boolean;
  observe?: ((key: Metric) => void) | undefined;
  onReady?: (r: { tests: TestResult[]; renderMs: number }) => void;
  onState?: (state: unknown) => void;
  onInteraction?: (n: number) => void;
};

/**
 * Runs one generated interface in an isolated frame: scripts only, opaque origin, and a content
 * policy inside the document that blocks every network request.
 */
export function SandboxFrame({
  spec,
  initialState,
  title,
  hidden,
  compact,
  observe,
  onReady,
  onState,
  onInteraction,
}: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const cb = useRef({ onReady, onState, onInteraction, observe });
  cb.current = { onReady, onState, onInteraction, observe };
  const first = useRef(initialState);
  const consent = !!observe;
  const doc = useMemo(() => {
    const html = buildDocument(spec, first.current);
    return consent ? html.replace("</body>", observer + "</body>") : html;
  }, [spec, consent]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      const d = e.data as {
        q?: string;
        type?: string;
        tests?: TestResult[];
        renderMs?: number;
        state?: unknown;
        n?: number;
        event?: Metric;
      } | null;
      if (!d || d.q !== "???") return;
      if (d.type === "cue" && d.event && events.includes(d.event)) cb.current.observe?.(d.event);
      else if (d.type === "ready" && Array.isArray(d.tests))
        cb.current.onReady?.({ tests: d.tests.slice(0, 30), renderMs: Number(d.renderMs) || 0 });
      else if (d.type === "state") cb.current.onState?.(d.state);
      else if (d.type === "interaction")
        cb.current.onInteraction?.(Math.min(500, Number(d.n) || 0));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={doc}
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      className={`${compact ? "h-[410px]" : "h-[640px]"} max-h-[78vh] w-full border border-ink bg-paper ${hidden ? "hidden" : "block"}`}
    />
  );
}
