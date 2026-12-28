import { VariantStudio } from "./VariantStudio";
import { aiEnabled } from "@/lib/lab/features";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { shareProject, unshareProject, useUser } from "@/lib/lab/cloud";
import { download, slug, toCsv } from "@/lib/lab/csv";
import {
  cancelRun,
  dismissFailure,
  SAMPLE_ROWS,
  startRun,
  useRun,
  type RunRequest,
} from "@/lib/lab/engine";
import { childChecks } from "@/lib/lab/evolve";
import { projectExport } from "@/lib/lab/files";
import { bindRows } from "@/lib/lab/normalize";
import { buildDocument } from "@/lib/lab/sandbox";
import { deleteProject, forkProject, logEvent, updateProject } from "@/lib/lab/store";
import {
  budgetOf,
  emptyMeasure,
  LIMITS,
  MAX_CAP,
  PATTERN_LABEL,
  tally,
  VARIANT_LETTERS,
  type Measure,
  type Project,
} from "@/lib/lab/types";
import { fmtDate, fmtMs, median } from "@/lib/lab/url";
import { EvolvePanel } from "./EvolvePanel";
import { Lineage } from "./Lineage";
import { OriginalView } from "./OriginalView";
import { Receipt } from "./Receipt";
import { ReleasePanel } from "./ReleasePanel";
import { SandboxFrame } from "./SandboxFrame";
import { SourcePanel } from "./SourcePanel";
import { Arrow, Label, Mark } from "./Wordmark";

const STAGE = {
  capture: "Reading the page you attached",
  generate: "Generating three interfaces",
  check: "Checking data against your source",
} as const;

function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular-nums">{((performance.now() - since) / 1000).toFixed(1)} s</span>;
}

export function Workbench({ project: p }: { project: Project }) {
  const navigate = useNavigate();
  const { user } = useUser();
  const { run, failure } = useRun(p.id);
  const [tab, setTab] = useState<number | "compare" | "original">(p.focus ?? 0);
  const [releaseAsk, setReleaseAsk] = useState(false);
  /** A challenge the person started with a request limit above one. Lives only while this page is open. */
  const [auto, setAuto] = useState<{
    limit: number;
    sent: number;
    after: string | undefined;
  } | null>(null);
  const [autoStatus, setAutoStatus] = useState("");
  const [shareAsk, setShareAsk] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [nonce, setNonce] = useState(0);
  const [attempt, setAttempt] = useState<{ key: string; start: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const lastTick = useRef<Record<string, number>>({});
  const capLogged = useRef(budgetOf(p).cap);

  const rev =
    p.revisions.find((r) => r.id === p.currentRevision) ?? p.revisions[p.revisions.length - 1];
  const revIndex = rev ? p.revisions.indexOf(rev) : -1;
  const specs = useMemo(
    () => (rev ? rev.specs.map((s) => bindRows(s, p.dataset)) : []),
    [rev, p.dataset],
  );
  const key = (i: number) => `${rev?.id}:${i}`;
  const measure = (i: number): Measure => p.measures[key(i)] ?? emptyMeasure();
  const winnerHere = rev && p.winner?.revisionId === rev.id ? p.winner.variant : undefined;
  const busy = Boolean(run);
  const budget = budgetOf(p);
  const noAi = !aiEnabled || busy || p.paused || budget.left <= 0;
  const original = p.source?.kind === "url" ? p.source : undefined;

  useEffect(() => {
    if (!auto || run) return;
    const stop = (why: string) => {
      setAuto(null);
      setAutoStatus(why);
      logEvent(p.id, { label: "Challenge stopped", detail: why });
    };
    const cur = p.revisions[p.revisions.length - 1];
    if (cur && cur.id !== auto.after && p.currentRevision !== cur.id)
      return stop("Stopped: you opened another version, so no repair was sent.");
    if (!cur || cur.id === auto.after)
      return stop(
        failure
          ? `Stopped after ${auto.sent - 1} of ${auto.limit} requests: ${failure.message}`
          : "Stopped: the request was cancelled before a new version arrived.",
      );
    if (p.paused) return stop("Stopped: the agent was paused.");
    const checks = childChecks(p, cur);
    if (!checks.reported)
      return setAutoStatus(
        `Request ${auto.sent} of ${auto.limit} done. Waiting for the new versions to report their checks.`,
      );
    if (!checks.failures.length)
      return stop(
        `Stopped after ${auto.sent} of ${auto.limit} requests: no check failed in v${p.revisions.indexOf(cur) + 1}. Skipped checks are not counted as passed.`,
      );
    if (auto.sent >= auto.limit)
      return stop(
        `Stopped at your limit of ${auto.limit} ${auto.limit === 1 ? "request" : "requests"}: ${checks.failures.length} ${checks.failures.length === 1 ? "check still fails" : "checks still fail"}. Nothing more was sent.`,
      );
    if (budgetOf(p).left <= 0)
      return stop(
        `Stopped: this agent's cap is used up, with ${checks.failures.length} failing ${checks.failures.length === 1 ? "check" : "checks"} left.`,
      );
    setAuto({ ...auto, sent: auto.sent + 1, after: cur.id });
    setAutoStatus(
      `Request ${auto.sent + 1} of ${auto.limit}: repairing ${checks.failures.length} failing ${checks.failures.length === 1 ? "check" : "checks"}.`,
    );
    void startRun(p.id, { kind: "repair", baseRevision: cur.id, evidence: checks.failures });
  }, [auto, run, failure, p]);

  const patch = (k: string, fn: (m: Measure) => Measure, touch = false) =>
    updateProject(
      p.id,
      (x) => ({ ...x, measures: { ...x.measures, [k]: fn(x.measures[k] ?? emptyMeasure()) } }),
      touch,
    );

  const go = (request: RunRequest) => {
    setTab(0);
    void startRun(p.id, request);
  };

  const submitInstruction = (focus?: number) => {
    const text = instruction.trim();
    if (!text) return;
    setInstruction("");
    go({
      kind: "follow-up",
      instruction: text.slice(0, LIMITS.instruction),
      ...(focus != null ? { focus } : {}),
    });
  };

  const exportHtml = (i: number) => {
    const spec = specs[i];
    if (!spec) return;
    download(`${slug(spec.title)}.html`, buildDocument(spec, p.states[key(i)]), "text/html");
    logEvent(p.id, { label: `Interface ${VARIANT_LETTERS[i]} exported as standalone HTML` });
  };

  const share = async () => {
    setShareBusy(true);
    try {
      if (p.shareToken) {
        await unshareProject(p.id);
        logEvent(p.id, { label: "Share link revoked" });
      } else {
        await shareProject(p.id);
        logEvent(p.id, { label: "Share link created" });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sharing failed.");
    } finally {
      setShareBusy(false);
    }
  };
  const shareUrl =
    p.shareToken && typeof window !== "undefined"
      ? `${window.location.origin}/shared/${p.shareToken}`
      : "";

  const exportCompare = () => {
    const rows = specs.map((s, i) => {
      const m = measure(i);
      const done = m.trials.filter((t) => t.completed);
      return [
        VARIANT_LETTERS[i] ?? "",
        s.title,
        s.pattern,
        m.tests ? `${tally(m.tests).passed}/${tally(m.tests).ran}` : "",
        m.tests ? tally(m.tests).skipped : "",
        m.renderMs ?? "",
        m.interactions,
        Math.round(m.activeMs / 1000),
        m.trials.length,
        done.length,
        median(done.map((t) => t.ms / 1000)) ?? "",
        ...p.criteria.map((c) => m.scores[c] ?? ""),
      ];
    });
    download(
      `${slug(p.name)}-comparison.csv`,
      toCsv(
        [
          "variant",
          "title",
          "pattern",
          "checks_passed_of_run",
          "checks_skipped",
          "first_render_ms",
          "interactions",
          "active_seconds",
          "timed_attempts",
          "completed",
          "median_seconds",
          ...p.criteria,
        ],
        rows,
      ),
      "text/csv",
    );
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-24 pt-8 sm:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Mark />
        <Label>Agent</Label>
        <Label className="text-muted-foreground">
          {rev ? `v${revIndex + 1} of ${p.revisions.length}` : "not run yet"} · updated{" "}
          {fmtDate(p.updatedAt)}
          {p.paused ? " · paused" : ""}
          {p.forkOf ? " · fork" : ""}
        </Label>
      </div>
      <input
        aria-label="Agent name"
        value={p.name}
        maxLength={80}
        onChange={(e) => updateProject(p.id, (x) => ({ ...x, name: e.target.value }))}
        className="display-type mt-3 w-full bg-transparent text-4xl text-ink outline-hidden focus:bg-card sm:text-6xl"
      />
      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-ink"
          disabled={busy || p.paused || (aiEnabled && noAi)}
          onClick={() => go({ kind: aiEnabled ? (rev ? "retry" : "generate") : "local" })}
        >
          {aiEnabled ? (rev ? "Run again" : "Run") : "Run locally"} <Arrow />
        </button>
        <button
          type="button"
          className="btn-line"
          onClick={() => {
            updateProject(p.id, (x) => ({ ...x, paused: !x.paused }));
            logEvent(p.id, { label: p.paused ? "Agent resumed" : "Agent paused" });
          }}
        >
          {p.paused ? "Resume" : "Pause"}
        </button>
        <button
          type="button"
          className="btn-line"
          onClick={() => {
            const f = forkProject(p);
            void navigate({ to: "/lab/$id", params: { id: f.id } });
          }}
        >
          Fork
        </button>
        <button
          type="button"
          className="btn-line"
          onClick={() => download(`${slug(p.name)}.qqq.json`, projectExport(p), "application/json")}
        >
          Export JSON
        </button>
        {user ? (
          <button
            type="button"
            className="btn-line"
            disabled={shareBusy}
            aria-expanded={shareAsk}
            onClick={() => (p.shareToken ? void share() : setShareAsk((v) => !v))}
          >
            {p.shareToken ? "Revoke share link" : "Share"}
          </button>
        ) : (
          <Link to="/auth" className="btn-line">
            Sign in to share
          </Link>
        )}
        {confirmDelete ? (
          <>
            <button
              type="button"
              className="btn-ink !bg-signal !border-signal"
              onClick={() => {
                cancelRun(p.id);
                deleteProject(p.id);
                void navigate({ to: "/work" });
              }}
            >
              Confirm delete
            </button>
            <button type="button" className="btn-line" onClick={() => setConfirmDelete(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className="btn-line" onClick={() => setConfirmDelete(true)}>
            Delete
          </button>
        )}
      </div>
      {shareAsk && !p.shareToken && (
        <section
          aria-label="Before you share"
          className="mt-4 max-w-[70ch] border border-signal bg-card p-4 text-sm"
        >
          <Label className="text-signal">Sharing is off until you turn it on</Label>
          <p className="mt-2">
            A share link lets anyone who has it read a copy of this agent without signing in. The
            copy includes:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>the task, your follow-up instructions and the event log</li>
            {p.source && (
              <li>
                the captured source: {p.source.text.length.toLocaleString()} characters
                {p.source.finalUrl || p.source.url
                  ? ` from ${p.source.finalUrl ?? p.source.url}`
                  : " you pasted or imported"}
              </li>
            )}
            {p.dataset && (
              <li>
                your whole file {p.dataset.name}: all {p.dataset.rows.length} rows and{" "}
                {p.dataset.columns.length} columns, including the{" "}
                {Math.min(SAMPLE_ROWS, p.dataset.rows.length)} sample rows that were sent to the AI
                service
              </li>
            )}
            <li>
              all {p.revisions.length} {p.revisions.length === 1 ? "version" : "versions"}, the
              edits you made inside the interfaces, your scores and timings
            </li>
          </ul>
          <p className="mt-2 text-muted-foreground">
            Your email address is not included. You can revoke the link at any time; copies people
            already saved stay with them.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-ink"
              disabled={shareBusy}
              onClick={() => void share().then(() => setShareAsk(false))}
            >
              Create share link
            </button>
            <button type="button" className="btn-line" onClick={() => setShareAsk(false)}>
              Keep it private
            </button>
          </div>
        </section>
      )}
      {shareUrl && (
        <p className="mt-3 flex flex-wrap items-center gap-3 font-mono text-xs">
          <span className="text-muted-foreground">
            Anyone with this link can view a read-only copy:
          </span>
          <a className="break-all underline underline-offset-2" href={shareUrl}>
            {shareUrl}
          </a>
          <button
            type="button"
            className="label-mono underline underline-offset-4"
            onClick={() =>
              void navigator.clipboard.writeText(shareUrl).then(
                () => toast("Link copied"),
                () => toast.error("Copy failed. Select the link instead."),
              )
            }
          >
            Copy
          </button>
        </p>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[340px_minmax(0,1fr)]">
        <aside className="space-y-6">
          <section aria-label="Task" className="border border-ink bg-card">
            <header className="border-b border-ink px-4 py-2.5">
              <Label>Task</Label>
            </header>
            <textarea
              aria-label="Task"
              value={p.task}
              maxLength={LIMITS.task}
              rows={4}
              disabled={busy}
              onChange={(e) => updateProject(p.id, (x) => ({ ...x, task: e.target.value }))}
              placeholder="what are you trying to do?"
              className="block w-full resize-y bg-transparent p-4 text-[15px] leading-snug outline-hidden placeholder:text-muted-foreground"
            />
            <p className="border-t border-rule px-4 py-2 font-mono text-[11px] text-muted-foreground">
              Edits apply on the next run.
            </p>
          </section>

          <section
            aria-label="Request budget"
            className={`border bg-card ${budget.left ? "border-ink" : "border-signal"}`}
          >
            <header className="flex items-center justify-between border-b border-ink px-4 py-2.5">
              <Label>Request budget</Label>
              <span
                data-testid="budget-left"
                className={`label-mono ${budget.left ? "text-muted-foreground" : "text-signal"}`}
              >
                {budget.left} left
              </span>
            </header>
            <div className="space-y-2 p-4 text-sm">
              <p className="font-mono text-xs" role="status">
                {budget.used} of {budget.cap} AI requests used
                {budget.since
                  ? `, counted since ${fmtDate(budget.since)}`
                  : ", counting starts with the next request"}
                .
              </p>
              {budget.left <= 0 && (
                <p className="font-mono text-xs text-signal">
                  Cap reached. Run, follow up, combine and challenge are blocked for this agent
                  until you raise the cap. Reading, exporting, releasing and local mode still work.
                </p>
              )}
              <label className="flex items-center gap-2">
                <span className="label-mono">Cap</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_CAP}
                  step={1}
                  aria-label="Request cap for this agent"
                  className="field-line !w-24"
                  value={budget.cap}
                  onChange={(e) => {
                    const n = Math.min(
                      MAX_CAP,
                      Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    );
                    updateProject(p.id, (x) => ({
                      ...x,
                      budget: {
                        cap: n,
                        used: budgetOf(x).used,
                        log: budgetOf(x).log,
                        ...(x.budget?.since ? { since: x.budget.since } : {}),
                      },
                    }));
                  }}
                  onBlur={() => {
                    if (capLogged.current !== budget.cap) {
                      capLogged.current = budget.cap;
                      logEvent(p.id, { label: `Request cap set to ${budget.cap} by you` });
                    }
                  }}
                />
                <span className="font-mono text-[11px] text-muted-foreground">requests</span>
              </label>
              <p className="text-xs text-muted-foreground">
                One unit is one generation request sent to the AI service, counted when it is sent,
                including one you cancel. Local mode and a page that cannot be read cost nothing.
                This is your own usage control for this agent. It is not billing protection and does
                not limit other agents or the workspace's AI credits.
              </p>
            </div>
          </section>

          <SourcePanel
            source={p.source}
            dataset={p.dataset}
            pendingUrl={p.pendingUrl}
            disabled={busy}
            onChange={(next) => {
              dismissFailure(p.id);
              updateProject(p.id, (x) => {
                const y = { ...x };
                if (next.source === null) delete y.source;
                else if (next.source) y.source = next.source;
                if (next.dataset === null) delete y.dataset;
                else if (next.dataset) y.dataset = next.dataset;
                if (next.pendingUrl === null) delete y.pendingUrl;
                else if (next.pendingUrl) y.pendingUrl = next.pendingUrl;
                return y;
              });
              logEvent(p.id, {
                label: next.dataset
                  ? "Dataset attached"
                  : next.source
                    ? "Source supplied by you"
                    : next.pendingUrl
                      ? "URL attached"
                      : "Source or data removed",
              });
            }}
          />

          {p.memory.length > 0 && (
            <section aria-label="Memory" className="border border-ink bg-card">
              <header className="border-b border-ink px-4 py-2.5">
                <Label>Memory: instructions kept for every run</Label>
              </header>
              <ul className="divide-y divide-rule">
                {p.memory.map((m, i) => (
                  <li key={`${i}-${m}`} className="flex items-start gap-3 px-4 py-2 text-sm">
                    <span className="min-w-0 flex-1 break-words">{m}</span>
                    <button
                      type="button"
                      aria-label={`Forget: ${m}`}
                      className="font-mono text-signal"
                      onClick={() =>
                        updateProject(p.id, (x) => ({
                          ...x,
                          memory: x.memory.filter((_, j) => j !== i),
                        }))
                      }
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {p.revisions.length > 0 && (
            <section aria-label="Revision history" className="border border-ink bg-card">
              <header className="border-b border-ink px-4 py-2.5">
                <Label>Revisions</Label>
              </header>
              <ol className="divide-y divide-rule">
                {p.revisions.map((r, i) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        updateProject(p.id, (x) => ({ ...x, currentRevision: r.id }), false);
                        setTab(0);
                      }}
                      aria-current={r.id === rev?.id}
                      className={`block w-full px-4 py-2.5 text-left font-mono text-xs hover:bg-paper-deep ${r.id === rev?.id ? "bg-paper-deep" : ""}`}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold">
                          v{i + 1} {r.kind}
                          {r.parents?.length
                            ? ` of ${r.kind === "repair" ? `v${r.parents[0]?.version}` : r.parents.map((q) => `${VARIANT_LETTERS[q.variant]} v${q.version}`).join(" + ")}`
                            : ""}
                          {r.unmet?.length ? " · merge incomplete" : ""}
                          {p.winner?.revisionId === r.id
                            ? ` · winner ${VARIANT_LETTERS[p.winner.variant]}`
                            : ""}
                        </span>
                        <span
                          className={r.engine === "local" ? "text-signal" : "text-muted-foreground"}
                        >
                          {r.engine === "local" ? "LOCAL MODE" : "AI"} · {fmtMs(r.ms)}
                        </span>
                      </span>
                      {r.instruction && (
                        <span className="mt-1 block break-words text-muted-foreground">
                          {r.instruction}
                        </span>
                      )}
                      <span className="mt-1 block text-[10px] text-muted-foreground">
                        {fmtDate(r.at)}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <Receipt
            title="Run receipt"
            sub={p.name}
            events={p.events.slice(-40)}
            footer="Every line is a step that happened in this agent."
          />
        </aside>

        <div className="min-w-0">
          {run && (
            <div
              role="status"
              className="mb-6 flex flex-wrap items-center gap-4 border border-ink bg-ink px-4 py-3 font-mono text-xs text-paper"
            >
              <span className="caret-block !h-3 !w-2" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                {STAGE[run.stage]}
                {run.stage === "generate" && run.chars > 0
                  ? `: ${run.chars.toLocaleString()} characters received`
                  : ""}
              </span>
              <Elapsed since={run.startedAt} />
              <button
                type="button"
                onClick={() => cancelRun(p.id)}
                className="border border-paper px-3 py-1 uppercase tracking-[0.08em] hover:bg-signal hover:border-signal"
              >
                Cancel
              </button>
            </div>
          )}
          {failure && !run && (
            <div role="alert" className="mb-6 border border-signal bg-card p-4">
              <Label className="text-signal">
                {failure.source ? "The page could not be read" : "Run failed"}
              </Label>
              <p className="mt-2 text-[15px]">{failure.message}</p>
              {failure.source && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Open the page yourself, copy its text and use + Paste text in the Evidence panel,
                  or import a CSV or JSON file. You can also remove the URL and run from your
                  description alone.
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {!failure.budget && (
                  <button type="button" className="btn-ink" onClick={() => go(failure.request)}>
                    Retry
                  </button>
                )}
                {failure.canLocal && (
                  <button type="button" className="btn-line" onClick={() => go({ kind: "local" })}>
                    Use local mode (no AI)
                  </button>
                )}
                <button type="button" className="btn-line" onClick={() => dismissFailure(p.id)}>
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {!rev
            ? !run && (
                <div className="border border-dashed border-ink p-8 sm:p-12">
                  <h2 className="display-type text-4xl sm:text-5xl">Nothing generated yet.</h2>
                  <p className="mt-4 max-w-[52ch] text-muted-foreground">
                    Check the task and evidence on the left, then run. You get three working
                    interfaces to try. Local mode arranges your own data without the AI service.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-ink"
                      disabled={noAi}
                      onClick={() => go({ kind: "generate" })}
                    >
                      Run <Arrow />
                    </button>
                    <button
                      type="button"
                      className="btn-line"
                      disabled={p.paused}
                      onClick={() => go({ kind: "local" })}
                    >
                      Local mode (no AI)
                    </button>
                  </div>
                </div>
              )
            : null}
          {!rev && original && !run && (
            <div className="mt-6">
              <OriginalView source={original} />
            </div>
          )}
          {!rev ? null : (
            <>
              {rev.engine === "local" && rev.notes[0]?.startsWith("Manually tuned") ? (
                <p className="mb-4 font-mono text-xs">{rev.notes[0]}</p>
              ) : (
                rev.engine === "local" && (
                  <p className="mb-4 border border-signal px-4 py-2 font-mono text-xs">
                    <span className="text-signal">LOCAL MODE.</span> These three were arranged by
                    fixed rules from your own data. No AI was used and nothing was interpreted.
                  </p>
                )
              )}
              {rev.providers && (
                <div
                  className="mb-4 border border-ink bg-background p-3 font-mono text-xs"
                  aria-live="polite"
                >
                  {p.winner?.revisionId === rev.id
                    ? rev.providers.map((v, i) => (
                        <p
                          key={i}
                          className={p.winner?.variant === i ? "font-bold text-signal" : ""}
                        >
                          {["A", "B", "C"][i]} · {v} {p.winner?.variant === i ? " · WINNER" : ""}
                        </p>
                      ))
                    : "BLIND TRIAL · Pick a winner to reveal the three models."}
                </div>
              )}
              {!p.release && rev.specs.length > 1 && (
                <VariantStudio
                  key={p.id + ":" + rev.id}
                  p={p}
                  base={rev}
                  locked={busy || p.paused || !!attempt}
                  onApply={(i) => {
                    setTab(i);
                    setAttempt(null);
                    setReleaseAsk(false);
                  }}
                />
              )}
              <div
                role="tablist"
                aria-label="Interfaces"
                className="flex flex-wrap border-b border-ink"
              >
                {specs.map((s, i) => (
                  <button
                    key={i}
                    role="tab"
                    type="button"
                    aria-selected={tab === i}
                    onClick={() => setTab(i)}
                    className={`-mb-px flex min-w-0 items-baseline gap-2 border border-b-0 px-4 py-2.5 text-left ${tab === i ? "border-ink bg-card" : "border-transparent text-muted-foreground hover:text-ink"}`}
                  >
                    <span className="display-type text-2xl">{VARIANT_LETTERS[i]}</span>
                    <span className="label-mono hidden truncate sm:inline">
                      {PATTERN_LABEL[s.pattern]}
                    </span>
                    {winnerHere === i && <span className="label-mono text-signal">winner</span>}
                  </button>
                ))}
                {original && (
                  <button
                    role="tab"
                    type="button"
                    aria-selected={tab === "original"}
                    onClick={() => setTab("original")}
                    className={`-mb-px ml-auto border border-b-0 px-4 py-2.5 label-mono ${tab === "original" ? "border-ink bg-card" : "border-transparent text-muted-foreground hover:text-ink"}`}
                  >
                    Original
                  </button>
                )}
                <button
                  role="tab"
                  type="button"
                  aria-selected={tab === "compare"}
                  onClick={() => setTab("compare")}
                  className={`-mb-px ${original ? "" : "ml-auto"} border border-b-0 px-4 py-2.5 label-mono ${tab === "compare" ? "border-ink bg-card" : "border-transparent text-muted-foreground hover:text-ink"}`}
                >
                  Compare
                </button>
              </div>

              {specs.map((s, i) => {
                const m = measure(i);
                const k = key(i);
                const shown = tab === i;
                const sum = tally(m.tests);
                return (
                  <div
                    key={`${k}:${nonce}`}
                    className={shown ? "pt-4" : "hidden"}
                    role="tabpanel"
                    aria-label={`Interface ${VARIANT_LETTERS[i]}`}
                  >
                    <SandboxFrame
                      spec={s}
                      initialState={p.states[k]}
                      title={`Interface ${VARIANT_LETTERS[i]}: ${s.title}`}
                      onReady={(r) =>
                        patch(k, (x) => ({ ...x, tests: r.tests, renderMs: r.renderMs }))
                      }
                      onState={(state) =>
                        updateProject(p.id, (x) => ({ ...x, states: { ...x.states, [k]: state } }))
                      }
                      onInteraction={(n) => {
                        const now = Date.now();
                        const gap = now - (lastTick.current[k] ?? 0);
                        lastTick.current[k] = now;
                        patch(k, (x) => ({
                          ...x,
                          interactions: x.interactions + n,
                          activeMs: x.activeMs + (gap < 5000 ? gap : 600),
                        }));
                      }}
                    />
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className={
                          winnerHere === i ? "btn-ink !bg-signal !border-signal" : "btn-ink"
                        }
                        onClick={() => {
                          if (winnerHere === i) {
                            updateProject(p.id, (x) => {
                              const { winner: _w, ...rest } = x;
                              return rest;
                            });
                            logEvent(p.id, { label: `Winner cleared` });
                          } else if (rev) {
                            updateProject(p.id, (x) => ({
                              ...x,
                              winner: {
                                revisionId: rev.id,
                                variant: i,
                                at: new Date().toISOString(),
                              },
                            }));
                            logEvent(p.id, {
                              label: `Winner selected: ${VARIANT_LETTERS[i]} in v${revIndex + 1}`,
                              detail: s.title,
                            });
                          }
                        }}
                      >
                        {winnerHere === i ? "Winner. Click to clear" : "Select as winner"}
                      </button>
                      {attempt?.key === k ? (
                        <>
                          <span className="font-mono text-xs">
                            Timing: <Elapsed since={attempt.start} />
                          </span>
                          <button
                            type="button"
                            className="btn-line"
                            onClick={() => {
                              const ms = Math.round(performance.now() - attempt.start);
                              patch(
                                k,
                                (x) => ({
                                  ...x,
                                  trials: [
                                    ...x.trials,
                                    { at: new Date().toISOString(), ms, completed: true },
                                  ],
                                }),
                                true,
                              );
                              logEvent(p.id, {
                                label: `Timed attempt on ${VARIANT_LETTERS[i]}: task done`,
                                ms,
                              });
                              setAttempt(null);
                            }}
                          >
                            Task done
                          </button>
                          <button
                            type="button"
                            className="btn-line"
                            onClick={() => {
                              const ms = Math.round(performance.now() - attempt.start);
                              patch(
                                k,
                                (x) => ({
                                  ...x,
                                  trials: [
                                    ...x.trials,
                                    { at: new Date().toISOString(), ms, completed: false },
                                  ],
                                }),
                                true,
                              );
                              logEvent(p.id, {
                                label: `Timed attempt on ${VARIANT_LETTERS[i]}: gave up`,
                                ms,
                              });
                              setAttempt(null);
                            }}
                          >
                            Gave up
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn-line"
                          disabled={attempt != null}
                          onClick={() => setAttempt({ key: k, start: performance.now() })}
                        >
                          Start timed attempt
                        </button>
                      )}
                      <button type="button" className="btn-line" onClick={() => exportHtml(i)}>
                        Export HTML
                      </button>
                      {winnerHere === i && (
                        <button
                          type="button"
                          className="btn-line"
                          aria-expanded={releaseAsk}
                          onClick={() => setReleaseAsk((v) => !v)}
                        >
                          Release winner
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-line"
                        onClick={() => {
                          updateProject(p.id, (x) => {
                            const { [k]: _s, ...rest } = x.states;
                            return { ...x, states: rest };
                          });
                          setNonce((n) => n + 1);
                        }}
                      >
                        Reset my edits
                      </button>
                    </div>
                    {winnerHere === i && releaseAsk && (
                      <ReleasePanel p={p} onClose={() => setReleaseAsk(false)} />
                    )}
                    <details className="mt-3 border border-rule bg-card">
                      <summary className="cursor-pointer px-4 py-2 font-mono text-xs">
                        {m.tests
                          ? `${sum.passed} of ${sum.ran} self checks passed${sum.skipped ? `, ${sum.skipped} skipped` : ""}, first render ${fmtMs(m.renderMs)}`
                          : "Self checks have not reported yet"}
                      </summary>
                      <ul className="divide-y divide-rule border-t border-rule font-mono text-xs">
                        {(m.tests ?? []).map((t) => (
                          <li key={t.name} className="flex gap-3 px-4 py-1.5">
                            {(() => {
                              const st = t.status ?? (t.pass ? "pass" : "fail");
                              return (
                                <span
                                  className={
                                    st === "pass"
                                      ? "text-sage-deep"
                                      : st === "skip"
                                        ? "text-muted-foreground"
                                        : "text-signal"
                                  }
                                >
                                  {st === "pass" ? "PASS" : st === "skip" ? "SKIP" : "FAIL"}
                                </span>
                              );
                            })()}
                            <span className="min-w-0 flex-1">{t.name}</span>
                            <span className="text-muted-foreground">{t.detail}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                );
              })}

              {tab === "original" && original && (
                <div className="pt-4" role="tabpanel" aria-label="Original">
                  <OriginalView source={original} />
                </div>
              )}
              <Lineage p={p} rev={rev} index={typeof tab === "number" ? tab : null} />

              {tab === "compare" && (
                <div className="pt-4">
                  <p className="mb-3 max-w-[70ch] text-sm text-muted-foreground">
                    Everything here was measured in this browser or entered by you. Empty cells mean
                    it has not happened yet.
                  </p>
                  <div className="overflow-x-auto border border-ink">
                    <table className="w-full min-w-[640px] border-collapse text-sm">
                      <thead>
                        <tr className="bg-sage/40">
                          <th className="label-mono w-52 border-b border-ink p-3 text-left">
                            Measure
                          </th>
                          {specs.map((s, i) => (
                            <th
                              key={i}
                              className="border-b border-l border-ink p-3 text-left align-top"
                            >
                              <span className="display-type text-2xl">{VARIANT_LETTERS[i]}</span>
                              {winnerHere === i && (
                                <span className="label-mono ml-2 text-signal">winner</span>
                              )}
                              <span className="mt-1 block text-xs font-normal">{s.title}</span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="font-mono text-xs [&_td]:border-l [&_td]:border-rule [&_td]:p-3 [&_th]:p-3 [&_th]:text-left [&_th]:font-medium [&_tr]:border-b [&_tr]:border-rule">
                        <tr>
                          <th>Approach</th>
                          {specs.map((s, i) => (
                            <td key={i} className="font-sans text-[13px]">
                              {s.approach}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th>Pattern</th>
                          {specs.map((s, i) => (
                            <td key={i}>{PATTERN_LABEL[s.pattern]}</td>
                          ))}
                        </tr>
                        <tr>
                          <th>Rows from your data</th>
                          {specs.map((s, i) => (
                            <td key={i}>
                              {s.rows.length} ({s.rowSource})
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th>Self checks passed</th>
                          {specs.map((_, i) => {
                            const m = measure(i);
                            const sum = tally(m.tests);
                            const bad = (m.tests ?? []).filter(
                              (t) => (t.status ?? (t.pass ? "pass" : "fail")) === "fail",
                            );
                            return (
                              <td key={i}>
                                {m.tests
                                  ? `${sum.passed} of ${sum.ran} run${sum.skipped ? `, ${sum.skipped} skipped` : ""}`
                                  : ""}
                                {bad.length > 0 && (
                                  <span className="block text-signal">
                                    {bad.map((b) => b.name).join("; ")}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                        <tr>
                          <th>First render</th>
                          {specs.map((_, i) => (
                            <td key={i}>{fmtMs(measure(i).renderMs)}</td>
                          ))}
                        </tr>
                        <tr>
                          <th>Your interactions</th>
                          {specs.map((_, i) => (
                            <td key={i}>{measure(i).interactions || ""}</td>
                          ))}
                        </tr>
                        <tr>
                          <th>Your active time</th>
                          {specs.map((_, i) => (
                            <td key={i}>{measure(i).activeMs ? fmtMs(measure(i).activeMs) : ""}</td>
                          ))}
                        </tr>
                        <tr>
                          <th>Timed attempts</th>
                          {specs.map((_, i) => {
                            const t = measure(i).trials;
                            const done = t.filter((x) => x.completed);
                            const med = median(done.map((x) => x.ms));
                            return (
                              <td key={i}>
                                {t.length
                                  ? `${done.length} of ${t.length} done${med != null ? `, median ${fmtMs(med)}` : ""}`
                                  : ""}
                              </td>
                            );
                          })}
                        </tr>
                        {p.criteria.map((c, ci) => (
                          <tr key={ci}>
                            <th>
                              <span className="flex items-center gap-2">
                                <input
                                  aria-label="Criterion"
                                  defaultValue={c}
                                  maxLength={40}
                                  onBlur={(e) => {
                                    const v = e.target.value.trim();
                                    if (!v || v === c || p.criteria.includes(v)) {
                                      e.target.value = c;
                                      return;
                                    }
                                    updateProject(p.id, (x) => ({
                                      ...x,
                                      criteria: x.criteria.map((y) => (y === c ? v : y)),
                                      measures: Object.fromEntries(
                                        Object.entries(x.measures).map(([mk, mv]) => {
                                          const { [c]: old, ...rest } = mv.scores;
                                          return [
                                            mk,
                                            {
                                              ...mv,
                                              scores: old != null ? { ...rest, [v]: old } : rest,
                                            },
                                          ];
                                        }),
                                      ),
                                    }));
                                  }}
                                  className="min-w-0 flex-1 border border-transparent bg-transparent px-1 py-0.5 hover:border-rule"
                                />
                                <button
                                  type="button"
                                  aria-label={`Remove criterion ${c}`}
                                  className="text-signal"
                                  onClick={() =>
                                    updateProject(p.id, (x) => ({
                                      ...x,
                                      criteria: x.criteria.filter((y) => y !== c),
                                    }))
                                  }
                                >
                                  ×
                                </button>
                              </span>
                            </th>
                            {specs.map((_, i) => (
                              <td key={i}>
                                <span
                                  role="radiogroup"
                                  aria-label={`${c}, interface ${VARIANT_LETTERS[i]}`}
                                  className="flex gap-1"
                                >
                                  {[1, 2, 3, 4, 5].map((n) => (
                                    <button
                                      key={n}
                                      type="button"
                                      role="radio"
                                      aria-checked={measure(i).scores[c] === n}
                                      onClick={() =>
                                        patch(
                                          key(i),
                                          (x) => ({ ...x, scores: { ...x.scores, [c]: n } }),
                                          true,
                                        )
                                      }
                                      className={`size-7 border ${measure(i).scores[c] === n ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink"}`}
                                    >
                                      {n}
                                    </button>
                                  ))}
                                </span>
                              </td>
                            ))}
                          </tr>
                        ))}
                        <tr className="bg-paper-deep">
                          <th>Your average score</th>
                          {specs.map((_, i) => {
                            const vals = p.criteria
                              .map((c) => measure(i).scores[c])
                              .filter((v): v is number => v != null);
                            return (
                              <td key={i} className="text-base font-semibold">
                                {vals.length
                                  ? `${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)} / 5 (${vals.length} of ${p.criteria.length} scored)`
                                  : ""}
                              </td>
                            );
                          })}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-line"
                      disabled={p.criteria.length >= 8}
                      onClick={() =>
                        updateProject(p.id, (x) => {
                          let n = 1;
                          while (x.criteria.includes(`My criterion ${n}`)) n++;
                          return { ...x, criteria: [...x.criteria, `My criterion ${n}`] };
                        })
                      }
                    >
                      + Criterion
                    </button>
                    <button type="button" className="btn-line" onClick={exportCompare}>
                      Export comparison CSV
                    </button>
                  </div>
                </div>
              )}

              <form
                className="mt-8 border border-ink bg-card"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitInstruction();
                }}
              >
                <header className="border-b border-ink px-4 py-2.5">
                  <Label>
                    {aiEnabled
                      ? "Follow up"
                      : "Enable the AI gateway to evolve or combine versions"}
                  </Label>
                </header>
                <div className="flex items-stretch">
                  <span
                    className="flex items-center pl-4 font-mono text-lg text-signal"
                    aria-hidden="true"
                  >
                    &gt;
                  </span>
                  <input
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    maxLength={LIMITS.instruction}
                    disabled={noAi}
                    aria-label="Follow-up instruction"
                    placeholder="what should change?"
                    className="min-w-0 flex-1 bg-transparent px-3 py-3.5 font-mono text-sm outline-hidden placeholder:text-muted-foreground"
                  />
                </div>
                <div className="flex flex-wrap gap-2 border-t border-rule p-2">
                  <button type="submit" className="btn-ink" disabled={noAi || !instruction.trim()}>
                    Apply to all three
                  </button>
                  <button
                    type="button"
                    className="btn-line"
                    disabled={noAi || !instruction.trim() || winnerHere == null}
                    onClick={() => submitInstruction(winnerHere)}
                  >
                    Evolve winner {winnerHere != null ? VARIANT_LETTERS[winnerHere] : ""}
                  </button>
                  {winnerHere != null && rev && (
                    <button
                      type="button"
                      className="btn-line"
                      onClick={() => {
                        const f = forkProject(p, { revisionId: rev.id, variant: winnerHere });
                        void navigate({ to: "/lab/$id", params: { id: f.id } });
                      }}
                    >
                      Fork from winner
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-line ml-auto"
                    disabled={busy || p.paused}
                    onClick={() => go({ kind: "local" })}
                  >
                    Local mode (no AI)
                  </button>
                </div>
                {winnerHere == null && (
                  <p className="border-t border-rule px-4 py-2 font-mono text-[11px] text-muted-foreground">
                    Select a winner to evolve it into three new versions.
                  </p>
                )}
              </form>
              <EvolvePanel
                p={p}
                rev={rev}
                revIndex={revIndex}
                blocked={noAi}
                status={autoStatus}
                onRun={go}
                onChallenge={(request, limit) => {
                  setAutoStatus(`Request 1 of ${limit}: challenging the winner.`);
                  setAuto({ limit, sent: 1, after: p.currentRevision });
                  go(request);
                }}
              />
              {rev.notes.length > 0 && (
                <ul className="mt-4 space-y-1 font-mono text-[11px] text-muted-foreground">
                  {rev.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
