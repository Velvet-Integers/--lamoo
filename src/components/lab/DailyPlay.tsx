import { useEffect, useMemo, useRef, useState } from "react";
import { PeerReview } from "./DailyPeer";
import { Link, useHydrated } from "@tanstack/react-router";
import { useReducedMotion } from "motion/react";
import {
  CASES,
  fieldChoiceLabel,
  type CaseDef,
  type Context,
  type Data,
  type NativeRecord,
  type OptionId,
  type Outcome,
  type Params,
} from "@/lib/lab/daily/cases";
import {
  CONFIDENCE,
  parseDay,
  shiftDay,
  EVIDENCE_LABEL,
  LETTERS,
  aiPrompt,
  caseSearch,
  checkParams,
  grade,
  isDefault,
  leanExpected,
  leanHref,
  leanTheorem,
  linkFor,
  nativeRecord,
  nextCase,
  parseLetter,
  prettyDay,
  receiptText,
  recordKey,
  type Confidence,
  type Resolved,
} from "@/lib/lab/daily/engine";
import {
  getBook,
  markSeen,
  recordFirst,
  setAi,
  updateBook,
  useBook,
  useBookSaved,
} from "@/lib/lab/daily/records";
import { download } from "@/lib/lab/csv";
import { FRAMES, frameByRole } from "@/lib/lab/gallery";
import { Arrow, Label, Mark } from "./Wordmark";

type NativeState = { status: "idle" | "loading" | "ready" | "error"; record?: NativeRecord };

/** Reads the pinned public record only when a case needs it. */
function useNative(needed: boolean): NativeState {
  const [state, setState] = useState<NativeState>({ status: needed ? "loading" : "idle" });
  useEffect(() => {
    if (!needed) return;
    let live = true;
    fetch("/sol2lean/native.json", { credentials: "omit" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("unavailable"))))
      .then((json: unknown) => {
        if (!live) return;
        const record = nativeRecord(json);
        setState(record ? { status: "ready", record } : { status: "error" });
      })
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, [needed]);
  return state;
}

/** Copies text and reports the result right beside the button. Falls back to a selectable field. */
function CopyButton({
  label,
  text,
  className = "btn-line",
  disabled = false,
}: {
  label: string;
  text: () => string;
  className?: string;
  disabled?: boolean;
}) {
  const [state, setState] = useState<"idle" | "ok" | "fail">("idle");
  const [value, setValue] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    const t = text();
    setValue(t);
    try {
      await navigator.clipboard.writeText(t);
      setState("ok");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setState("idle"), 2500);
    } catch {
      setState("fail");
    }
  };
  return (
    <span className="inline-flex min-w-0 max-w-full flex-col gap-1">
      <button type="button" className={className} onClick={() => void copy()} disabled={disabled}>
        {label}
      </button>
      <span aria-live="polite" className="label-mono min-h-[1em] text-muted-foreground">
        {state === "ok"
          ? "Copied"
          : state === "fail"
            ? "Copy was blocked. Select the text below."
            : ""}
      </span>
      {state === "fail" && (
        <textarea
          readOnly
          rows={3}
          value={value}
          aria-label={`${label}, text to select`}
          className="field-line text-[11px]"
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </span>
  );
}

function ContextCard({ c }: { c: Context }) {
  if (c.kind === "code")
    return (
      <figure className="border border-terminal-rule bg-terminal text-terminal-foreground">
        <figcaption className="border-b border-terminal-rule px-4 py-2 font-mono text-[11px] uppercase tracking-[0.14em] text-terminal-muted">
          &gt;_ {c.title}
        </figcaption>
        <pre className="overflow-x-auto px-4 py-4 font-mono text-[13px] leading-6 text-terminal-acid sm:text-[15px]">
          {c.lines.join("\n")}
        </pre>
        {c.footer && (
          <p className="border-t border-terminal-rule px-4 py-2 font-mono text-[11px] text-terminal-muted">
            {c.footer}
          </p>
        )}
      </figure>
    );
  if (c.kind === "timeline")
    return (
      <figure className="border border-ink bg-card px-4 py-5 shadow-(--shadow-sheet) sm:px-6">
        <figcaption className="label-mono border-b border-dashed border-ink pb-3">
          {c.title}
        </figcaption>
        <ol className="mt-4 border-l border-ink">
          {c.events.map((e, i) => (
            <li key={i} className="relative pb-4 pl-5 last:pb-0">
              <span
                aria-hidden="true"
                className={`absolute -left-[5px] top-1 size-[9px] ${i === c.events.length - 1 ? "bg-signal" : "bg-ink"}`}
              />
              <div className="label-mono text-muted-foreground">{e.at}</div>
              <div className="mt-1 text-[15px] leading-snug sm:text-base">{e.text}</div>
            </li>
          ))}
        </ol>
        {c.footer && (
          <p className="mt-4 border-t border-dashed border-ink pt-3 font-mono text-[11px] text-muted-foreground">
            {c.footer}
          </p>
        )}
      </figure>
    );
  return (
    <figure className="perforated bg-card px-4 py-4 sm:px-5 sm:py-7 font-mono text-[12px] leading-5 text-ink shadow-(--shadow-sheet) sm:text-[13px]">
      <figcaption className="border-b border-dashed border-ink pb-2 sm:pb-3 text-center">
        <span className="block text-[13px] font-semibold tracking-[0.2em]">???</span>
        <span className="label-mono mt-1 block">{c.title}</span>
      </figcaption>
      <dl className="divide-y divide-dashed divide-rule">
        {c.rows.map((r) => (
          <div
            key={r.k}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-1.5 sm:py-2"
          >
            <dt className="min-w-0 text-muted-foreground">{r.k}</dt>
            <dd className="max-w-[19ch] text-right font-medium break-words sm:max-w-none">{r.v}</dd>
          </div>
        ))}
      </dl>
      {c.footer && (
        <p className="border-t border-dashed border-ink pt-2 sm:pt-3 text-center text-[11px] text-muted-foreground">
          {c.footer}
        </p>
      )}
    </figure>
  );
}

const toDraft = (p: Params) =>
  Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)]));
function fromDraft(def: CaseDef, d: Record<string, string>): Params {
  const out: Params = {};
  for (const f of def.fields) {
    const raw = d[f.key] ?? "";
    out[f.key] =
      f.kind === "int" ? (/^\d{1,10}$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN) : raw;
  }
  return out;
}

type Run = { params: Params; outcome: Outcome; counted: boolean | null; before?: string };

export function DailyPlay({ r, today }: { r: Resolved; today: string }) {
  const { def, params } = r;
  const hydrated = useHydrated();
  const reduce = useReducedMotion();
  const book = useBook();
  const saved = useBookSaved();
  const native = useNative(def.needs === "native");
  const data: Data = useMemo(
    () => (native.record ? { native: native.record } : {}),
    [native.record],
  );
  const ready = !def.needs || native.status === "ready";
  const key = recordKey(def, params);
  const entry = book.entries[key];

  const [choice, setChoice] = useState<OptionId | null>(null);
  const [confidence, setConfidence] = useState<Confidence>(0);
  const [first, setFirst] = useState<Run | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [shown, setShown] = useState(0);
  const [draft, setDraft] = useState(() => toDraft(params));
  const variation = fromDraft(def, draft);
  const draftError = checkParams(def, variation);
  const traceRef = useRef<HTMLDivElement>(null);

  const steps = run?.outcome.steps ?? [];
  const done = !!run && shown >= steps.length;
  const options = def.options(params);
  const optionLabel = (p: Params, id: OptionId) =>
    `${LETTERS[id]}. ${def.options(p).find((o) => o.id === id)?.label ?? ""}`;
  const frame = FRAMES[frameByRole(first ? "test" : def.photo)] ?? FRAMES[0];
  const no = CASES.indexOf(def) + 1;
  const result = first && choice ? grade(first.outcome, choice, confidence) : null;

  useEffect(() => {
    if (!run) return;
    if (reduce) return setShown(run.outcome.steps.length);
    setShown(0);
    const t = window.setInterval(
      () => setShown((n) => (n >= run.outcome.steps.length ? (window.clearInterval(t), n) : n + 1)),
      170,
    );
    return () => window.clearInterval(t);
  }, [run, reduce]);

  const showTrace = () =>
    requestAnimationFrame(() => {
      const trace = traceRef.current;
      trace?.focus({ preventScroll: true });
      trace?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    });
  const lock = () => {
    if (!choice || !ready || first) return;
    const outcome = def.run(params, data);
    const g = grade(outcome, choice, confidence);
    const res = recordFirst(getBook(), key, {
      choice,
      confidence,
      correct: g.correct,
      at: new Date().toISOString(),
    });
    updateBook(() => res.book);
    const next: Run = { params, outcome, counted: res.counted };
    setFirst(next);
    setRun(next);
    showTrace();
  };
  const rerun = () => {
    if (!run) return;
    if (draftError) return;
    const p = variation;
    setShown(0);
    const outcome = def.run(p, data);
    updateBook((b) => markSeen(b, recordKey(def, p)));
    setRun({
      params: p,
      outcome,
      counted: null,
      before: optionLabel(run.params, run.outcome.answer),
    });
    showTrace();
  };
  const replay = () => {
    setChoice(null);
    setConfidence(0);
    setFirst(null);
    setRun(null);
    setShown(0);
    setDraft(toDraft(params));
    requestAnimationFrame(() => document.getElementById("daily-question")?.focus());
  };

  const practice = !first && !!(entry?.first || entry?.seen);
  const origin = () => window.location.origin;
  const shareSearch =
    r.mode === "case" || !r.day || !isDefault(def, params)
      ? caseSearch(def, params)
      : { date: r.day };
  const changed = run && !!run.before && run.before !== optionLabel(run.params, run.outcome.answer);
  const lean = run ? leanHref(def, run.params) : null;
  const theorem = run ? leanTheorem(def, run.params) : null;
  const receipt = () =>
    run
      ? receiptText({
          def,
          params: run.params,
          data,
          outcome: run.outcome,
          day: run === first ? r.day : null,
          link: linkFor(origin(), caseSearch(def, run.params)),
          ...(run === first && entry?.first ? { first: entry.first } : {}),
          ...(run === first && entry?.ai ? { ai: entry.ai } : {}),
          at: new Date().toISOString(),
        })
      : "";

  return (
    <div
      data-testid="daily-play"
      data-ready={hydrated}
      className="mx-auto max-w-[1180px] px-4 pb-16 sm:px-8"
    >
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule py-4">
        <span className="flex items-center gap-3">
          <Mark />
          <Label>What happens next?</Label>
        </span>
        <Label className="text-muted-foreground">
          {r.mode === "case" ? "Catalogue" : r.day === today ? "Today" : "Daily"}
          {r.day ? ` · ${prettyDay(r.day)} UTC` : ""}
        </Label>
        <Label className="text-muted-foreground sm:ml-auto">
          Case {String(no).padStart(2, "0")} / {String(CASES.length).padStart(2, "0")} ·{" "}
          {def.domain}
        </Label>
      </header>

      <nav
        aria-label="Challenge days"
        className="mt-3 flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-[0.06em]"
      >
        {r.day && parseDay(shiftDay(r.day, -1)) && (
          <Link
            to="/daily"
            search={{ date: shiftDay(r.day, -1) }}
            className="py-2 underline underline-offset-4 hover:text-signal"
          >
            Previous day
          </Link>
        )}
        <Link to="/daily" className="py-2 underline underline-offset-4 hover:text-signal">
          Today
        </Link>
        {r.day && parseDay(shiftDay(r.day, 1)) && (
          <Link
            to="/daily"
            search={{ date: shiftDay(r.day, 1) }}
            className="py-2 underline underline-offset-4 hover:text-signal"
          >
            Next day
          </Link>
        )}
        <a
          href="#catalogue"
          className="ml-auto py-2 underline underline-offset-4 hover:text-signal"
        >
          All cases
        </a>
      </nav>

      {r.notices.map((n) => (
        <p
          key={n}
          role="status"
          className="mt-4 border border-signal px-3 py-2 font-mono text-[12px] text-ink"
        >
          {n}
        </p>
      ))}

      <div className="mt-5 grid gap-5 sm:gap-8 lg:mt-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-14">
        <div className="min-w-0">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
            <div className="min-w-0">
              <p className="label-mono text-signal">
                {def.title}
                {isDefault(def, params) ? "" : " · changed conditions"}
              </p>
              <h1
                id="daily-question"
                tabIndex={-1}
                className="mt-3 font-display text-[clamp(1.85rem,7.2vw,3.3rem)] leading-[0.98] font-bold tracking-[-0.055em] text-ink outline-hidden"
              >
                {def.question(params)}
              </h1>
            </div>
            {frame && (
              <div className="w-16 shrink-0 rotate-3 border border-ink bg-card p-1 shadow-(--shadow-photo) sm:w-24 lg:w-28">
                <img
                  src={frame.src}
                  alt={frame.alt}
                  width={frame.width}
                  height={frame.height}
                  className="block aspect-square w-full object-cover"
                />
              </div>
            )}
          </div>
          <div className="mt-4 max-w-[560px] sm:mt-6 lg:mt-8">
            {def.needs && native.status === "loading" ? (
              <p
                role="status"
                className="border border-rule px-4 py-6 font-mono text-[13px] text-muted-foreground"
              >
                Reading the pinned record…
              </p>
            ) : def.needs && native.status === "error" ? (
              <p role="alert" className="border border-signal px-4 py-6 font-mono text-[13px]">
                The pinned record could not be read, so this case cannot be played right now. Pick
                another case from the catalogue below.
              </p>
            ) : (
              <ContextCard c={def.context(params, data)} />
            )}
          </div>
        </div>

        <section
          aria-label="Your answer"
          className="min-w-0 self-start border border-ink bg-card p-4 sm:p-5 lg:sticky lg:top-20"
        >
          <fieldset disabled={!!first || !ready} className="min-w-0">
            <legend className="label-mono">Your answer</legend>
            <div className="mt-3 grid gap-2">
              {options.map((o) => {
                const picked = choice === o.id;
                const isAnswer = done && first?.outcome.answer === o.id;
                const wrongPick = done && picked && !isAnswer;
                return (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => setChoice(o.id)}
                    className={`grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border px-3 py-2.5 text-left text-base font-medium transition-colors sm:text-lg ${
                      isAnswer
                        ? "border-ink bg-sage text-ink"
                        : wrongPick
                          ? "border-signal text-ink"
                          : picked
                            ? "border-ink bg-ink text-paper"
                            : "border-ink text-ink hover:bg-paper-deep"
                    } disabled:cursor-default`}
                  >
                    <span className="keycap">{LETTERS[o.id]}</span>
                    <span className="min-w-0 break-words">{o.label}</span>
                    {done && (isAnswer || picked) && (
                      <span className="font-mono text-[9px] shrink-0">
                        {isAnswer ? (picked ? "Result · yours" : "Result") : "Yours"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-5" role="group" aria-labelledby="daily-confidence">
              <p id="daily-confidence" className="label-mono">
                How sure are you? <span className="text-muted-foreground">Optional</span>
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {CONFIDENCE.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-pressed={confidence === c.value}
                    onClick={() => setConfidence(confidence === c.value ? 0 : c.value)}
                    className={`min-h-10 border px-1 py-2 font-mono text-[11px] uppercase tracking-[0.06em] ${confidence === c.value ? "border-ink bg-ink text-paper" : "border-ink text-ink hover:bg-paper-deep"} disabled:cursor-default`}
                  >
                    {c.label} <span aria-hidden="true">·</span> {c.value}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[13px] leading-snug text-muted-foreground">
                Choose how many points to risk. A correct call earns that many points. A miss costs
                the same.
              </p>
            </div>
          </fieldset>

          {!first ? (
            <>
              <button
                type="button"
                onClick={lock}
                disabled={!choice || !ready}
                className="btn-ink mt-5 min-h-12 w-full !text-[13px]"
              >
                Lock in and run <Arrow />
              </button>
              <p className="mt-2 text-[13px] leading-snug text-muted-foreground">
                {practice
                  ? "You have already seen this one. This run is practice and will not change your record."
                  : choice
                    ? "Your answer is fixed once the run starts."
                    : "Pick an answer. Nothing is revealed until you run it."}
              </p>
            </>
          ) : null}

          <div aria-live="polite" aria-atomic="true" className="mt-4">
            {first && !done && run === first && (
              <p className="font-mono text-[13px] text-muted-foreground">Running…</p>
            )}
            {first && result && (done || run !== first) && (
              <div
                className={`border-l-4 py-1 pl-3 ${result.correct ? "border-sage-deep" : "border-signal"}`}
              >
                <p className="text-xl font-bold tracking-[-0.03em]">
                  {result.correct ? "Right." : "Not this time."}
                </p>
                <p className="mt-1 text-[15px] leading-snug">
                  Result: {optionLabel(params, first.outcome.answer)} You said:{" "}
                  {choice ? optionLabel(params, choice) : ""}
                </p>
                <p className="mt-1 font-mono text-[12px] text-muted-foreground">
                  {confidence
                    ? `Stake ${result.stake > 0 ? "+" : ""}${result.stake}. `
                    : "No stake. "}
                  {first.counted
                    ? saved
                      ? "Counted as your first attempt."
                      : "Counted for this visit only: this browser is not saving the record."
                    : "Practice run, your record is unchanged."}
                </p>
              </div>
            )}
          </div>

          <AiCompare
            def={def}
            params={params}
            data={data}
            entryKey={key}
            ready={ready}
            answer={first && (done || run !== first) ? first.outcome.answer : null}
          />
          {choice && first && run === first && done && (
            <PeerReview
              variant={key}
              options={options.map((o) => optionLabel(params, o.id))}
              me={options.findIndex((o) => o.id === choice)}
              confidence={confidence || null}
              correct={options.findIndex((o) => o.id === first.outcome.answer)}
            />
          )}
        </section>
      </div>

      {run && (
        <div tabIndex={-1} ref={traceRef} className="mt-10 scroll-mt-20">
          <section
            aria-label="Trace"
            className="border border-terminal-rule bg-terminal text-terminal-foreground"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-terminal-rule px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-terminal-muted sm:px-6">
              <span>
                &gt;_ {run.before ? "rerun" : "run"} · {def.id}
              </span>
              <span>{EVIDENCE_LABEL[def.evidence]}</span>
            </div>
            {run.before && (
              <p className="border-b border-terminal-rule px-4 py-3 font-mono text-[13px] text-terminal-foreground sm:px-6">
                ? {def.question(run.params)}
              </p>
            )}
            <ol className="px-4 py-4 font-mono text-[13px] leading-6 sm:px-6 sm:text-[14px]">
              {steps.slice(0, shown).map((s, i) => (
                <li
                  key={`${i}-${s.label}`}
                  className="rise-in grid gap-x-4 border-b border-dashed border-terminal-rule py-1.5 last:border-b-0 sm:grid-cols-[2.2rem_minmax(0,0.8fr)_minmax(0,1.2fr)]"
                >
                  <span className="hidden text-terminal-muted sm:block">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 text-terminal-muted">{s.label}</span>
                  <span className="min-w-0 break-words text-terminal-acid">{s.value}</span>
                </li>
              ))}
              {!done && (
                <li aria-hidden="true" className="py-1.5">
                  <span className="caret-block" />
                </li>
              )}
            </ol>
            {done && (
              <p className="rise-in border-t border-terminal-rule px-4 py-4 font-mono text-[15px] font-semibold text-terminal-acid sm:px-6 sm:text-lg">
                RESULT{" "}
                <span className="text-terminal-foreground">
                  {optionLabel(run.params, run.outcome.answer)}
                </span>
              </p>
            )}
          </section>
          {done && run.before && (
            <p
              aria-live="polite"
              className={`mt-3 border-l-4 py-1 pl-3 font-mono text-[13px] ${changed ? "border-signal" : "border-rule"}`}
            >
              Before: {run.before} Now: {optionLabel(run.params, run.outcome.answer)}{" "}
              {changed ? "The outcome changed." : "Same outcome."}
            </p>
          )}

          {done && (
            <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-14">
              <div className="min-w-0">
                <section aria-labelledby="daily-why">
                  <h2 id="daily-why" className="label-mono">
                    In plain words
                  </h2>
                  <p className="mt-3 max-w-[58ch] text-xl leading-snug text-ink sm:text-[1.4rem]">
                    {run.outcome.why}
                  </p>
                </section>

                <section
                  aria-labelledby="daily-evidence"
                  className="mt-8 border-t border-rule pt-5"
                >
                  <h2 id="daily-evidence" className="label-mono">
                    What this shows
                  </h2>
                  <p className="mt-3 inline-block border border-ink px-2 py-1 font-mono text-[11px] uppercase tracking-[0.1em]">
                    {EVIDENCE_LABEL[def.evidence]}
                  </p>
                  <p className="mt-3 max-w-[64ch] text-[15px] leading-relaxed text-ink/85">
                    {def.evidenceNote}
                  </p>
                  <ul className="mt-4 grid gap-2">
                    {def.sources.map((s) => (
                      <li key={s.url} className="min-w-0">
                        <a
                          href={s.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-full items-baseline gap-2 text-[15px] underline underline-offset-4 hover:text-signal"
                        >
                          <span className="min-w-0 break-words">{s.label}</span>
                          <span className="label-mono shrink-0 no-underline">Source ↗</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>

                {theorem && lean && (
                  <section aria-labelledby="daily-lean" className="mt-8 border-t border-rule pt-5">
                    <h2 id="daily-lean" className="label-mono">
                      Prove it yourself
                    </h2>
                    <pre className="mt-3 overflow-x-auto border border-terminal-rule bg-terminal px-4 py-3 font-mono text-[13px] leading-6 text-terminal-acid">
                      {theorem}
                    </pre>
                    <p className="mt-3 max-w-[64ch] text-[15px] leading-relaxed text-ink/85">
                      {leanExpected(def, run.params)
                        ? "Lean should accept this statement."
                        : "Lean should refuse this statement, because the claimed value is not what the definition gives."}{" "}
                      The checker opens with it filled in and waits. Nothing runs until you press
                      its button, and the first check downloads about 47 MB.
                    </p>
                    <a
                      href={lean}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-line mt-3"
                    >
                      Verify in Lean 4 · optional 47 MB ↗
                    </a>
                  </section>
                )}
              </div>

              <div className="min-w-0">
                <section aria-labelledby="daily-change" className="border border-ink p-4 sm:p-5">
                  <h2 id="daily-change" className="label-mono">
                    Change the conditions
                  </h2>
                  <p className="mt-2 text-[14px] leading-snug text-muted-foreground">
                    Build your own variation of this rule, rerun it, and share it unsolved.
                  </p>
                  <div className="mt-4 grid gap-4">
                    {def.fields.map((f) =>
                      f.kind === "choice" ? (
                        <div key={f.key} role="group" aria-labelledby={`f-${f.key}`}>
                          <p id={`f-${f.key}`} className="label-mono text-muted-foreground">
                            {f.label}
                          </p>
                          <div className="mt-1.5 grid gap-1.5">
                            {f.choices.map((c) => (
                              <button
                                key={c.value}
                                type="button"
                                aria-pressed={draft[f.key] === c.value}
                                onClick={() => setDraft({ ...draft, [f.key]: c.value })}
                                className={`min-h-10 border px-3 py-2 text-left text-[14px] ${draft[f.key] === c.value ? "border-ink bg-ink text-paper" : "border-rule text-ink hover:border-ink"}`}
                              >
                                {c.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <label key={f.key} className="block">
                          <span className="label-mono text-muted-foreground">
                            {f.label}
                            {f.unit ? ` (${f.unit})` : ""} · {f.min} to {f.max}
                          </span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={draft[f.key] ?? ""}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                [f.key]: e.target.value.slice(0, 64),
                              })
                            }
                            className="field-line mt-1.5 min-h-10"
                          />
                        </label>
                      ),
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap items-start gap-2">
                    <button
                      type="button"
                      onClick={rerun}
                      disabled={!!draftError}
                      className="btn-ink min-h-10"
                    >
                      Rerun <Arrow />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft(toDraft(params))}
                      className="btn-line min-h-10"
                    >
                      Reset
                    </button>
                  </div>
                  <p role="alert" className="mt-2 min-h-[1.2em] text-[13px] text-signal">
                    {draftError}
                  </p>
                  <CopyButton
                    label="Copy link to this variation, unsolved"
                    key={JSON.stringify(draft)}
                    disabled={!!draftError}
                    text={() => linkFor(origin(), caseSearch(def, variation))}
                  />
                  <p className="text-[12px] leading-snug text-muted-foreground">
                    The link holds the conditions only. No answer, no guess, nothing about you.
                  </p>
                </section>

                <section aria-labelledby="daily-inputs" className="mt-6">
                  <h2 id="daily-inputs" className="label-mono">
                    Inputs of this run
                  </h2>
                  <dl className="mt-2 divide-y divide-dashed divide-rule border-y border-rule font-mono text-[12px]">
                    {def.fields.map((f) => (
                      <div
                        key={f.key}
                        className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 py-1.5"
                      >
                        <dt className="min-w-0 text-muted-foreground">{f.label}</dt>
                        <dd className="min-w-0 break-words text-right">
                          {f.kind === "choice"
                            ? fieldChoiceLabel(def, f.key, String(run.params[f.key]))
                            : `${run.params[f.key]}${f.unit ? ` ${f.unit}` : ""}`}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              </div>
            </div>
          )}

          {done && (
            <>
              <details className="mt-8 border border-rule">
                <summary className="label-mono cursor-pointer px-4 py-3 hover:text-signal">
                  Evidence receipt
                </summary>
                <div className="border-t border-rule p-4">
                  <pre
                    tabIndex={0}
                    aria-label="Evidence receipt text"
                    className="max-h-96 overflow-auto bg-card p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap break-words"
                  >
                    {receipt()}
                  </pre>
                  <button
                    type="button"
                    className="btn-line mt-3"
                    onClick={() =>
                      download(`what-happens-next-${def.id}.txt`, receipt(), "text/plain")
                    }
                  >
                    Download receipt (.txt)
                  </button>
                </div>
              </details>
              <nav aria-label="After the run" className="mt-6 flex flex-wrap items-start gap-2">
                <Link to="/daily" search={{ case: nextCase(def).id }} className="btn-ink min-h-11">
                  Next case <Arrow />
                </Link>
                <button type="button" onClick={replay} className="btn-line min-h-11">
                  Replay
                </button>
                <a href="#catalogue" className="btn-line min-h-11">
                  All cases
                </a>
              </nav>
            </>
          )}
        </div>
      )}

      {!run && (
        <div className="mt-8 flex flex-wrap items-start gap-x-3 gap-y-1">
          <CopyButton
            label={shareSearch.date ? "Copy link to this day" : "Copy link to this case"}
            text={() => linkFor(origin(), shareSearch)}
          />
        </div>
      )}
    </div>
  );
}

/** Lets the player put the same public question to an outside AI and bring its letter back. Nothing is sent from here. */
function AiCompare({
  def,
  params,
  data,
  entryKey,
  ready,
  answer,
}: {
  def: CaseDef;
  params: Params;
  data: Data;
  entryKey: string;
  ready: boolean;
  answer: OptionId | null;
}) {
  const ai = useBook().entries[entryKey]?.ai;
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const save = () => {
    const letter = parseLetter(text);
    if (!letter) return setError("Enter the single letter it replied with: A, B or C.");
    setError("");
    const label = name.trim().slice(0, 40);
    updateBook((b) => setAi(b, entryKey, label ? { letter, name: label } : { letter }));
    setText("");
  };
  return (
    <details className="mt-5 border-t border-rule pt-3">
      <summary className="label-mono cursor-pointer py-1 hover:text-signal">
        Ask an AI the same question
      </summary>
      <p className="mt-2 text-[13px] leading-snug text-muted-foreground">
        Copy the question and lettered options, paste them into any assistant yourself, then bring
        back its letter. This page contacts no AI.
      </p>
      <div className="mt-3">
        <CopyButton
          label="Copy challenge for AI"
          text={() => aiPrompt(def, params, data)}
          disabled={!ready}
        />
      </div>
      {ai ? (
        <div className="mt-1">
          <p aria-live="polite" className="text-[14px] leading-snug">
            External AI, self-reported by you{ai.name ? ` (${ai.name})` : ""}:{" "}
            <strong>{LETTERS[ai.letter]}</strong>
            {answer
              ? ai.letter === answer
                ? ". It was right."
                : ". It was wrong."
              : ". Graded after you run the case."}
          </p>
          <button
            type="button"
            className="label-mono mt-2 underline underline-offset-4 hover:text-signal"
            onClick={() => updateBook((b) => setAi(b, entryKey, null))}
          >
            Remove its answer
          </button>
        </div>
      ) : (
        <div className="mt-1 grid gap-2">
          <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2">
            <label className="block">
              <span className="label-mono text-muted-foreground">Letter</span>
              <input
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, 4))}
                className="field-line mt-1 min-h-10 uppercase"
                autoComplete="off"
              />
            </label>
            <label className="block min-w-0">
              <span className="label-mono text-muted-foreground">Which AI (optional)</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 40))}
                className="field-line mt-1 min-h-10"
                autoComplete="off"
              />
            </label>
          </div>
          <button type="button" onClick={save} className="btn-line min-h-10 justify-self-start">
            Import its answer
          </button>
          <p role="alert" className="min-h-[1.2em] text-[13px] text-signal">
            {error}
          </p>
        </div>
      )}
    </details>
  );
}
