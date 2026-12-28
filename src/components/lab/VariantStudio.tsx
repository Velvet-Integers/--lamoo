import { useState, useMemo, useEffect, useRef } from "react";
import { toast } from "sonner";
import { download } from "@/lib/lab/csv";
import { bindRows } from "@/lib/lab/normalize";
import { updateProject, logEvent } from "@/lib/lab/store";
import {
  adopt,
  decision,
  moveFirst,
  startObservation,
  cueReport,
  type CueReport,
  type Observation,
  type Metric,
} from "@/lib/lab/studio";
import {
  type Spec,
  type Revision,
  type Project,
  VARIANT_LETTERS as letters,
  PATTERN_LABEL,
  LIMITS,
} from "@/lib/lab/types";
import { SandboxFrame } from "./SandboxFrame";
const small =
  "border px-3 py-2 font-mono text-xs hover:underline disabled:opacity-45 disabled:cursor-not-allowed";
const input = "w-full block bg-paper text-ink border border-current/30 p-2 mt-1 font-sans text-sm";
const main = "bg-[#b5e395] text-black px-3 py-2 font-bold disabled:opacity-40";
const save = (name: string, data: unknown) =>
  download(name + ".json", JSON.stringify(data, null, 2), "application/json");
type Props = { p: Project; base: Revision; locked: boolean; onApply: (i: number) => void };
type Active = { i: number; since: number; result: Observation };

function Cue({ task, specs, disabled }: { task: string; specs: Spec[]; disabled: boolean }) {
  const [report, set] = useState<CueReport>();
  const [error, warn] = useState("");
  return (
    <details className="mt-4 border-t border-white/30 pt-3">
      <summary className="cursor-pointer">Cue · run a remote study</summary>
      <p className="my-3">
        Export task instructions and interface titles only. Review them before sharing. Use your own
        Cue server and an accessible link for each version. Nothing is uploaded by this page.
      </p>
      <button
        className={small}
        disabled={disabled || !task.trim()}
        onClick={() =>
          save("study", {
            format: "lamoo.cue.v1",
            task: task.trim(),
            variants: specs.map((s, i) => ({ variant: letters[i], title: s.title })),
          })
        }
      >
        Export study
      </button>{" "}
      <a
        className="underline"
        target="_blank"
        rel="noreferrer"
        href="https://github.com/Velvet-Integers/--lamoo/tree/main/tools/experiments#cue"
      >
        Setup instructions ↗
      </a>
      <p className="font-mono text-xs my-3 break-all">
        python3 tools/experiments/cue.py create study.json
      </p>
      <label className="inline-block cursor-pointer border p-2">
        Import Cue report
        <input
          type="file"
          className="sr-only"
          accept=".json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            set(undefined);
            warn("");
            try {
              if (f.size > 5_000_000) throw Error();
              set(cueReport.parse(JSON.parse(await f.text())).report);
            } catch {
              warn("Use a Cue report JSON file under 5 MB.");
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {report && (
        <div className="mt-3">
          <h4 className="font-bold">
            Imported Cue study · {report.totals.completed} of {report.totals.participants}{" "}
            participants completed
          </h4>
          {report.steps.map((s, i) => (
            <p key={i} className="mt-2 break-words">
              {s.title} · {s.completed}/{s.attempts} tasks completed ·{" "}
              {s.medianDurationMs === null
                ? "no timing"
                : (s.medianDurationMs / 1000).toFixed(1) + "s median"}{" "}
              · {s.friction.deadClicks} dead clicks · {s.friction.rageClicks} bursts ·{" "}
              {s.friction.tabSwitches} tab changes
            </p>
          ))}
        </div>
      )}
    </details>
  );
}
function Tune({ s, patch }: { s: Spec; patch: (s: Spec) => void }) {
  const choice = (title: string, value: string, change: (key: string) => void) => (
    <label className="block">
      {title}
      <select className={input} value={value} onChange={(e) => change(e.target.value)}>
        {!value && (
          <option value="" disabled>
            Choose field
          </option>
        )}
        {s.fields.map((f) => (
          <option key={f.key} value={f.key}>
            {f.label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <details>
      <summary className="cursor-pointer py-1">Layout &amp; labels</summary>
      <div className="space-y-2 py-2">
        <label>
          Instructions
          <textarea
            maxLength={320}
            value={s.approach}
            className={input}
            onChange={(e) => patch({ ...s, approach: e.target.value })}
          />
        </label>
        {s.fields.length > 1 &&
          choice("First field", s.fields[0]!.key, (k) => patch(moveFirst(s, k)))}
        {s.fields.length > 1 &&
          ["board", "checklist", "finder", "matrix"].includes(s.pattern) &&
          choice("Item title", s.titleField, (k) => patch({ ...s, titleField: k }))}
        {s.pattern === "board" && choice("Group by", s.groupBy, (k) => patch({ ...s, groupBy: k }))}
        {s.fields.map((f, i) => (
          <label className="block break-all" key={f.key}>
            {f.key}
            <input
              value={f.label}
              maxLength={LIMITS.label}
              className={input}
              onChange={(e) =>
                patch({
                  ...s,
                  fields: s.fields.map((v, j) => (j === i ? { ...v, label: e.target.value } : v)),
                })
              }
            />
          </label>
        ))}
        {s.inputs.map((f, i) => (
          <label className="block" key={i}>
            Input {i + 1}
            <input
              value={f.label}
              maxLength={80}
              className={input}
              onChange={(e) =>
                patch({
                  ...s,
                  inputs: s.inputs.map((v, j) => (j === i ? { ...v, label: e.target.value } : v)),
                })
              }
            />
          </label>
        ))}
      </div>
    </details>
  );
}
export function VariantStudio({ p, base, locked, onApply }: Props) {
  const [open, toggle] = useState(false);
  const [drafts, set] = useState(base.specs);
  const [task, setTask] = useState(p.task.slice(0, 1000));
  const [consent, allow] = useState(false);
  const [sessions, saveSessions] = useState<Observation[]>([]);
  const [active, select] = useState<number>();
  const running = useRef<Active | null>(null);
  const previews = useMemo(() => drafts.map((d) => bindRows(d, p.dataset)), [drafts, p.dataset]);
  const metric = (k: Metric) => {
    if (running.current) running.current.result[k]++;
  };
  useEffect(() => {
    const hide = () => {
      if (document.hidden && running.current) running.current.result.tabSwitches++;
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  function start(i: number) {
    if (!consent || running.current || locked || !task.trim()) return;
    running.current = {
      i,
      since: performance.now(),
      result: startObservation(base.id, task.trim(), letters[i]!, drafts[i]!),
    };
    select(i);
  }
  function stop(completed: boolean | null) {
    const r = running.current;
    if (!r) return;
    running.current = null;
    select(undefined);
    allow(false);
    if (completed !== null)
      saveSessions((v) => [
        ...v,
        { ...r.result, durationMs: Math.round(performance.now() - r.since), completed },
      ]);
  }
  function update(i: number, s: Spec) {
    set((list) => list.map((d, j) => (i === j ? s : d)));
  }
  function apply(i: number) {
    try {
      updateProject(p.id, (x) => adopt(x, base, drafts, i));
      logEvent(p.id, {
        label: "Variant " + letters[i] + " chosen in the studio",
        detail:
          Object.keys(decision(drafts, i, base).overridesFromDefault).length + " controls changed",
      });
      onApply(i);
      toast.success("Winner saved in a new revision. Use Release for the standalone version.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not apply this version.");
    }
  }
  return (
    <section className="bg-terminal text-terminal-foreground mb-6 px-4 py-4 text-sm">
      <button
        type="button"
        className="flex w-full items-center justify-between text-left gap-3"
        aria-expanded={open}
        disabled={active !== undefined}
        onClick={() => toggle(!open)}
      >
        <span>
          <span className="block font-mono uppercase tracking-wide text-xs text-[#b5e395]">
            VariantKit × Cue
          </span>
          <span className="font-semibold text-lg">Tune &amp; test side by side</span>
        </span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="mt-4 space-y-4">
          <p>
            These are temporary copies with fresh state. Choosing a winner saves all designs in a
            new revision. Release exports just the winner. Save any observations before changing
            revisions.
          </p>
          <label className="block">
            Task for the participant
            <input
              maxLength={1000}
              value={task}
              className={input}
              disabled={active !== undefined}
              onChange={(e) => setTask(e.target.value)}
            />
          </label>
          {active === undefined ? (
            <label className="block">
              <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} />{" "}
              I agree to count clicks, tab changes, time and completion for one task after I press
              Start. No screen, audio or keystrokes. Results stay in this tab until exported.
            </label>
          ) : (
            <div className="flex flex-wrap gap-2 items-center">
              <strong className="text-[#b5e395]">● Observing {letters[active]}</strong>
              <button className={main} onClick={() => stop(true)}>
                Task completed
              </button>
              <button className={small} onClick={() => stop(false)}>
                Couldn’t finish
              </button>
              <button className={small} onClick={() => stop(null)}>
                Discard observation
              </button>
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-3">
            {drafts.map((s, i) => (
              <div
                key={i}
                className={
                  "space-y-3 border p-3 min-w-0 " +
                  (active === i ? "border-[#b5e395]" : "border-white/30")
                }
                inert={active !== undefined && active !== i}
              >
                <h4 className="font-mono text-xs text-[#b5e395]">
                  {letters[i]} / {PATTERN_LABEL[s.pattern]}
                </h4>
                <fieldset disabled={active !== undefined} className="min-w-0">
                  <label>
                    Title {letters[i]}
                    <input
                      className={input}
                      value={s.title}
                      maxLength={90}
                      onChange={(e) => update(i, { ...s, title: e.target.value })}
                    />
                  </label>
                  <Tune s={s} patch={(d) => update(i, d)} />
                </fieldset>
                <SandboxFrame
                  spec={previews[i]!}
                  title={"Studio " + letters[i]}
                  compact
                  observe={active === i ? metric : undefined}
                />
                {active === i ? (
                  <div className="flex gap-2 flex-wrap">
                    <button className={main} onClick={() => stop(true)}>
                      Finish task
                    </button>
                    <button className={small} onClick={() => stop(false)}>
                      Stop early
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="font-mono text-xs">
                      {Object.keys(decision(drafts, i, base).overridesFromDefault).length} changed
                      controls
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={small}
                        disabled={locked || !consent || !task.trim()}
                        onClick={() => start(i)}
                      >
                        Start {letters[i]}
                      </button>
                      <button className={small} onClick={() => update(i, base.specs[i]!)}>
                        Reset
                      </button>
                      <button
                        className={small}
                        onClick={() => save("decision-" + letters[i], decision(drafts, i, base))}
                      >
                        Decision JSON
                      </button>
                      <button
                        className={main}
                        disabled={locked || drafts.some((d) => !d.title.trim())}
                        onClick={() => apply(i)}
                      >
                        Choose {letters[i]} &amp; save
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          <p className="text-xs">
            Dead clicks are clicks outside standard controls. Bursts are three nearby clicks in 750
            ms. Both are clues to review with the participant.
          </p>
          {sessions.length > 0 && (
            <div className="space-y-2">
              <h4>Observed tasks</h4>
              {sessions.map((r, i) => (
                <p key={i} className="font-mono text-xs break-words">
                  {r.variant} · {r.task} · {r.completed ? "completed" : "stopped"} ·{" "}
                  {(r.durationMs / 1000).toFixed(1)}s · {r.clicks} clicks · {r.deadClicks} dead ·{" "}
                  {r.rageClicks} bursts · {r.tabSwitches} tab changes
                </p>
              ))}
              <button
                className={small}
                onClick={() => save("observations", { format: "lamoo.observations.v1", sessions })}
              >
                Export observations
              </button>{" "}
              <button className={small} onClick={() => saveSessions([])}>
                Clear results
              </button>
            </div>
          )}
          <Cue task={task} specs={drafts} disabled={active !== undefined} />
        </div>
      )}
    </section>
  );
}
