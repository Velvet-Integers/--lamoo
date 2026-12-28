import { useSyncExternalStore } from "react";
import { capturePage } from "./lab.functions";
import { buildLocalSpecs } from "./local-engine";
import { normalizeSpec, outline, stripRows } from "./normalize";
import { dropOrphans, getLab, logEvent, pruneRevisions, updateProject } from "./store";
import { mergeCheck } from "./evolve";
import {
  budgetOf,
  LIMITS,
  uid,
  VARIANT_LETTERS,
  type Evidence,
  type Parent,
  type Project,
  type Revision,
  type Spec,
  type Dataset,
} from "./types";
import type { GenerateEvent, GenerateInput } from "./generate.server";

import { requestBlind } from "./connect/client";
export type RunRequest = {
  blind?: boolean;
  kind: "generate" | "retry" | "follow-up" | "local" | "combine" | "challenge" | "repair";
  instruction?: string;
  focus?: number;
  /** The revision the request builds on. Defaults to the one in view. */
  baseRevision?: string;
  /** Two different interfaces of the base revision and what to keep from each. */
  combine?: { a: number; b: number; keepA: string; keepB: string };
  /** Measured facts recorded in this browser, sent with a challenge or repair. */
  evidence?: string[];
};
export type RunStatus = {
  stage: "capture" | "generate" | "check";
  startedAt: number;
  chars: number;
};
export type RunFailure = {
  message: string;
  at: string;
  request: RunRequest;
  canLocal: boolean;
  source: boolean;
  budget?: boolean;
};

let running: Record<string, RunStatus> = {};
let failures: Record<string, RunFailure> = {};
const aborts = new Map<string, AbortController>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function useRun(id: string): {
  run: RunStatus | undefined;
  failure: RunFailure | undefined;
} {
  const run = useSyncExternalStore(
    subscribe,
    () => running[id],
    () => undefined,
  );
  const failure = useSyncExternalStore(
    subscribe,
    () => failures[id],
    () => undefined,
  );
  return { run, failure };
}

function setRun(id: string, r: RunStatus | undefined) {
  const next = { ...running };
  if (r) next[id] = r;
  else delete next[id];
  running = next;
  emit();
}

export function dismissFailure(id: string) {
  const next = { ...failures };
  delete next[id];
  failures = next;
  emit();
}

/** Stops every run and forgets failures. Used when the signed-in person changes. */
export function resetRuns() {
  aborts.forEach((a) => a.abort());
  failures = {};
  emit();
}

export function cancelRun(id: string) {
  aborts.get(id)?.abort();
}

export function sourcePayload(e: Evidence): NonNullable<GenerateInput["source"]> {
  return {
    origin:
      e.finalUrl ?? e.url ?? (e.kind === "file" ? "an imported file" : "text pasted by the person"),
    title: e.title,
    description: e.description,
    headings: e.headings,
    links: e.links,
    text: e.text,
  };
}

/** How many of the person's rows the AI service sees. The rest never leave the browser. */
export const SAMPLE_ROWS = 8;

export function datasetPayload(d: Dataset): NonNullable<GenerateInput["dataset"]> {
  return {
    name: d.name.slice(0, 200),
    columns: d.columns.map((c) => c.slice(0, LIMITS.key)),
    sample: d.rows.slice(0, SAMPLE_ROWS).map((r) => r.map((c) => c.slice(0, 160))),
    totalRows: d.totalRows,
  };
}

/** Calls the generation service and reads its event stream. */
export async function requestSpecs(
  input: GenerateInput,
  signal: AbortSignal,
  onProgress: (chars: number) => void,
  onDispatch?: () => void,
): Promise<{ specs: Spec[]; model: string; ms: number; unmet?: string }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error(
      "This browser is offline, so nothing was sent. Local mode still works without a connection.",
    );
  }
  onDispatch?.();
  const res = await fetch("/api/lab/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "The AI service could not be reached.");
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const ev = JSON.parse(line) as GenerateEvent;
      if (ev.t === "progress") onProgress(ev.chars);
      else if (ev.t === "done")
        return {
          specs: ev.specs,
          model: ev.model,
          ms: ev.ms,
          ...(ev.unmet ? { unmet: ev.unmet } : {}),
        };
      else throw new Error(ev.message);
    }
    if (done) break;
  }
  throw new Error("The AI service stopped before it finished. Retry the run.");
}

/** Counts one AI generation request against the agent's own cap, at the moment it is sent. */
function spend(id: string, kind: string) {
  const at = new Date().toISOString();
  updateProject(id, (x) => {
    const b = budgetOf(x);
    return {
      ...x,
      budget: {
        cap: b.cap,
        used: b.used + 1,
        since: b.since ?? at,
        log: [...b.log, { at, kind }].slice(-100),
      },
    };
  });
  const b = budgetOf(getLab().projects[id] ?? {});
  logEvent(id, {
    label: `AI request ${b.used} of ${b.cap} sent`,
    detail: `${kind}. ${b.left} left under this agent's cap.`,
  });
}

export const CAP_REACHED =
  "This agent has used every AI request under its cap, so nothing was sent. Raise the cap to continue. Reading, exporting and local mode still work.";

export function isRunning(id: string) {
  return Boolean(running[id]);
}

/** Runs one real pass for an agent: capture the source if needed, generate, validate, save. */
export async function startRun(id: string, request: RunRequest): Promise<boolean> {
  const first = getLab().projects[id];
  if (!first || running[id]) return false;
  if (first.paused) {
    failures = {
      ...failures,
      [id]: {
        message: "This agent is paused. Resume it to run again.",
        at: new Date().toISOString(),
        request,
        canLocal: false,
        source: false,
      },
    };
    emit();
    return false;
  }
  if (first.release) return false;
  if (request.kind !== "local" && budgetOf(first).left < (request.blind ? 3 : 1)) {
    failures = {
      ...failures,
      [id]: {
        message: request.blind
          ? "A blind trial needs three requests under this agent’s cap."
          : CAP_REACHED,
        at: new Date().toISOString(),
        request,
        canLocal: true,
        source: false,
        budget: true,
      },
    };
    logEvent(id, {
      label: "AI request blocked by this agent's cap",
      detail: `${budgetOf(first).used} of ${budgetOf(first).cap} used. Nothing was sent.`,
    });
    emit();
    return false;
  }
  if (request.kind !== "local" && typeof navigator !== "undefined" && navigator.onLine === false) {
    failures = {
      ...failures,
      [id]: {
        message:
          "This browser is offline, so nothing was sent. Local mode still works without a connection.",
        at: new Date().toISOString(),
        request,
        canLocal: true,
        source: false,
      },
    };
    emit();
    return false;
  }
  dismissFailure(id);
  const ctrl = new AbortController();
  aborts.set(id, ctrl);
  const t0 = performance.now();
  let stage = "capture" as RunStatus["stage"];
  const status = (s: RunStatus["stage"], chars = 0) => {
    stage = s;
    setRun(id, { stage: s, startedAt: t0, chars });
  };
  try {
    let p = first;
    if (!request.blind && p.pendingUrl && !p.source) {
      status("capture");
      const c0 = performance.now();
      const result = await capturePage({ data: { url: p.pendingUrl }, signal: ctrl.signal });
      const ms = Math.round(performance.now() - c0);
      if (!result.ok) {
        logEvent(id, { label: "Source capture failed", ms, detail: result.error, error: true });
        throw Object.assign(new Error(result.error), { source: true });
      }
      const ev = result.evidence;
      updateProject(id, (x) => {
        const { pendingUrl: _p, ...rest } = x;
        return { ...rest, source: ev };
      });
      logEvent(id, {
        label: "Source captured",
        ms,
        detail: `${ev.finalUrl ?? ev.url}: ${ev.headings.length} headings, ${ev.links.length} links, ${ev.text.length.toLocaleString()} characters${ev.truncated ? " (truncated at the limit)" : ""}`,
      });
      p = getLab().projects[id] ?? p;
    }

    let specs: Spec[];
    let engine: Revision["engine"] = "ai";
    let model: string | undefined;
    let providers: string[] | undefined;
    let genMs: number;
    let parents: Parent[] | undefined;
    let unmet: string[] | undefined;
    let pair: [Spec, Spec] | undefined;
    const baseRev = p.revisions.find((r) => r.id === (request.baseRevision ?? p.currentRevision));
    const baseVersion = baseRev ? p.revisions.indexOf(baseRev) + 1 : 0;
    if (request.kind === "local") {
      status("generate");
      const g0 = performance.now();
      specs = buildLocalSpecs(p.task, p.dataset, p.source);
      genMs = Math.round(performance.now() - g0);
      engine = "local";
    } else {
      status("generate");
      const c = request.combine;
      let base =
        request.kind === "generate" || request.kind === "retry"
          ? undefined
          : baseRev?.specs.map(outline);
      let focus = request.focus;
      if (request.kind === "combine") {
        const a = c ? baseRev?.specs[c.a] : undefined;
        const b = c ? baseRev?.specs[c.b] : undefined;
        if (!c || !baseRev || !a || !b || c.a === c.b)
          throw new Error("Choose two different interfaces to combine.");
        pair = [a, b];
        base = [outline(a), outline(b)];
        focus = undefined;
        parents = [c.a, c.b].map((variant) => ({
          revision: baseRev.id,
          version: baseVersion,
          variant,
        }));
      } else if (request.kind === "repair" && baseRev) {
        parents = baseRev.specs.map((_, variant) => ({
          revision: baseRev.id,
          version: baseVersion,
          variant,
        }));
      } else if (base && baseRev && focus != null) {
        parents = [{ revision: baseRev.id, version: baseVersion, variant: focus }];
      }
      if ((request.kind === "challenge" || request.kind === "repair") && !base)
        throw new Error("The version this builds on is no longer kept.");
      const memory = p.memory.slice(-LIMITS.memory);
      const input: GenerateInput = {
        task: p.task,
        ...(memory.length ? { memory } : {}),
        ...(request.instruction ? { instruction: request.instruction } : {}),
        ...(base ? { base } : {}),
        ...(base && focus != null ? { focus } : {}),
        ...(c && request.kind === "combine"
          ? {
              merge: {
                labels: [VARIANT_LETTERS[c.a] ?? "A", VARIANT_LETTERS[c.b] ?? "B"],
                keep: [c.keepA.slice(0, LIMITS.instruction), c.keepB.slice(0, LIMITS.instruction)],
              },
            }
          : {}),
        ...(request.evidence?.length
          ? { evidence: request.evidence.slice(0, 24).map((l) => l.slice(0, 400)) }
          : {}),
        ...(request.kind === "challenge" || request.kind === "repair"
          ? { mode: request.kind }
          : {}),
        ...(p.dataset ? { dataset: datasetPayload(p.dataset) } : {}),
        ...(p.source ? { source: sourcePayload(p.source) } : {}),
      };
      const out = request.blind
        ? await requestBlind(p.task, p.dataset, ctrl.signal, () => {
            for (let i = 0; i < 3; i++) spend(id, "blind");
          }).then((result) => {
            providers = result.providers;
            return result;
          })
        : await requestSpecs(
            input,
            ctrl.signal,
            (chars) => status("generate", chars),
            () => spend(id, request.kind),
          );
      if (request.kind === "combine")
        unmet = out.unmet?.trim()
          ? [`Reported by the AI service: ${out.unmet.trim()}`.slice(0, 600)]
          : [];
      specs = out.specs;
      model = out.model;
      genMs = out.ms;
    }

    status("check");
    const notes: string[] = [];
    const bound = specs.map((s, i) => {
      const n = normalizeSpec(s, { dataset: p.dataset, evidence: p.source });
      for (const note of n.notes) notes.push(`${["A", "B", "C"][i]}: ${note}`);
      return stripRows(n.spec);
    });
    if (pair && unmet && request.combine && bound[0]) {
      unmet.push(
        ...mergeCheck(bound[0], pair, [
          VARIANT_LETTERS[request.combine.a] ?? "A",
          VARIANT_LETTERS[request.combine.b] ?? "B",
        ]).unmet,
      );
    }
    const rev: Revision = {
      id: uid(),
      at: new Date().toISOString(),
      kind: request.kind,
      engine,
      ms: genMs,
      specs: bound,
      notes,
      ...(model ? { model } : {}),
      ...(providers ? { providers } : {}),
      ...(request.instruction ? { instruction: request.instruction } : {}),
      ...(parents ? { parents } : {}),
      ...(request.combine && request.kind === "combine"
        ? { keep: [request.combine.keepA, request.combine.keepB] }
        : {}),
      ...(unmet ? { unmet } : {}),
      ...(request.evidence?.length ? { evidence: request.evidence.slice(0, 24) } : {}),
    };
    updateProject(id, (x) => {
      const revisions = pruneRevisions(
        [...x.revisions, rev],
        [rev.id, x.winner?.revisionId, ...(parents ?? []).map((q) => q.revision)],
      );
      const { focus: _f, ...rest } = x;
      return {
        ...rest,
        revisions,
        states: dropOrphans(x.states, revisions),
        measures: dropOrphans(x.measures, revisions),
        currentRevision: rev.id,
        memory:
          request.instruction && request.kind === "follow-up"
            ? [...x.memory, request.instruction].slice(-LIMITS.memory)
            : x.memory,
      };
    });
    logEvent(id, {
      label:
        engine === "local"
          ? "Three interfaces arranged in local mode (no AI)"
          : request.kind === "combine"
            ? `${parents?.map((q) => VARIANT_LETTERS[q.variant]).join(" and ")} of v${baseVersion} combined`
            : request.kind === "challenge"
              ? `Winner ${VARIANT_LETTERS[request.focus ?? 0]} of v${baseVersion} challenged`
              : request.kind === "repair"
                ? `Repair of v${baseVersion} generated`
                : request.kind === "follow-up"
                  ? request.focus != null
                    ? "Winner evolved into three versions"
                    : "Follow-up applied"
                  : request.kind === "retry"
                    ? "Three interfaces regenerated"
                    : "Three interfaces generated",
      ms: genMs,
      detail: `${bound.map((s) => s.pattern).join(", ")}${model ? `, model ${model}` : ""}${request.instruction ? `. Instruction: ${request.instruction}` : ""}`,
    });
    for (const n of notes) logEvent(id, { label: "Data check", detail: n });
    for (const u of unmet ?? [])
      logEvent(id, { label: "Merge not fully satisfied", detail: u, error: true });
    return true;
  } catch (e) {
    const p = getLab().projects[id];
    if (ctrl.signal.aborted) {
      logEvent(id, { label: "Run cancelled by you", ms: Math.round(performance.now() - t0) });
    } else {
      const message = e instanceof Error ? e.message : "The run failed.";
      const source = Boolean((e as { source?: boolean }).source);
      if (!source)
        logEvent(id, {
          label: stage === "check" ? "Validation failed" : "Generation failed",
          detail: message,
          error: true,
        });
      failures = {
        ...failures,
        [id]: {
          message,
          at: new Date().toISOString(),
          request,
          canLocal: !source && request.kind !== "local" && Boolean(p),
          source,
        },
      };
    }
    return false;
  } finally {
    aborts.delete(id);
    setRun(id, undefined);
  }
}

export function pasteEvidence(text: string, kind: "paste" | "file" = "paste", name = ""): Evidence {
  const clean = text.replaceAll("\u0000", "");
  return {
    kind,
    fetchedAt: new Date().toISOString(),
    scope:
      kind === "file"
        ? `Text file "${name}" imported by you. Nothing was fetched.`
        : "Text pasted by you. Nothing was fetched.",
    title: name,
    description: "",
    headings: [],
    links: [],
    text: clean.slice(0, LIMITS.evidenceText),
    bytes: clean.length,
    truncated: clean.length > LIMITS.evidenceText,
  };
}
