import { useState } from "react";
import type { RunRequest } from "@/lib/lab/engine";
import { gatherEvidence } from "@/lib/lab/evolve";
import { LIMITS, VARIANT_LETTERS, budgetOf, type Project, type Revision } from "@/lib/lab/types";
import { Label } from "./Wordmark";

type Props = {
  p: Project;
  rev: Revision;
  revIndex: number;
  blocked: boolean;
  status: string;
  onRun: (r: RunRequest) => void;
  onChallenge: (r: RunRequest, limit: number) => void;
};

/** Combine two interfaces, or challenge the winner with what was really recorded about it. */
export function EvolvePanel({ p, rev, revIndex, blocked, status, onRun, onChallenge }: Props) {
  const [pick, setPick] = useState<number[]>([]);
  const [keep, setKeep] = useState<Record<number, string>>({});
  const [goal, setGoal] = useState("");
  const [limit, setLimit] = useState(1);
  const [ask, setAsk] = useState(false);
  const [a, b] = [...pick].sort();
  const w = p.winner;
  const wIndex = w ? p.revisions.findIndex((r) => r.id === w.revisionId) : -1;
  const ev = w && wIndex >= 0 ? gatherEvidence(p, w.revisionId, w.variant) : null;
  const left = budgetOf(p).left;

  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <form
        aria-label="Combine two interfaces"
        className="border border-ink bg-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (a == null || b == null) return;
          onRun({
            kind: "combine",
            baseRevision: rev.id,
            combine: { a, b, keepA: (keep[a] ?? "").trim(), keepB: (keep[b] ?? "").trim() },
          });
          setPick([]);
          setKeep({});
        }}
      >
        <header className="border-b border-ink px-4 py-2.5">
          <Label>Combine two</Label>
        </header>
        <div className="space-y-3 p-4 text-sm">
          <p className="text-muted-foreground">
            Pick two of the three in v{revIndex + 1} and say what to keep from each. You get a
            merged version first and two other ways to merge them.
          </p>
          <div role="group" aria-label="Interfaces to combine" className="flex gap-2">
            {rev.specs.map((s, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={pick.includes(i)}
                title={s.title}
                onClick={() =>
                  setPick((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i].slice(-2)))
                }
                className={`display-type size-11 border text-xl ${pick.includes(i) ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink"}`}
              >
                {VARIANT_LETTERS[i]}
              </button>
            ))}
          </div>
          {[a, b].map(
            (i) =>
              i != null && (
                <label key={i} className="block">
                  <span className="label-mono">
                    Keep from {VARIANT_LETTERS[i]}: {rev.specs[i]?.title}
                  </span>
                  <input
                    className="field-line mt-1"
                    value={keep[i] ?? ""}
                    maxLength={LIMITS.instruction}
                    onChange={(e) => setKeep((k) => ({ ...k, [i]: e.target.value }))}
                    placeholder="what should survive from this one?"
                  />
                </label>
              ),
          )}
          <button
            type="submit"
            className="btn-ink"
            disabled={
              blocked ||
              a == null ||
              b == null ||
              (!(keep[a] ?? "").trim() && !(keep[b] ?? "").trim())
            }
          >
            Combine {a != null && b != null ? `${VARIANT_LETTERS[a]} + ${VARIANT_LETTERS[b]}` : ""}
          </button>
          <p className="font-mono text-[11px] text-muted-foreground">
            Uses 1 AI request. Earlier versions and your winner stay as they are.
          </p>
        </div>
      </form>

      <form
        aria-label="Challenge winner"
        className="border border-ink bg-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!w || !ev) return;
          const text = goal.trim();
          if (!ev.has && !text) return setAsk(true);
          setAsk(false);
          onChallenge(
            {
              kind: "challenge",
              baseRevision: w.revisionId,
              focus: w.variant,
              ...(ev.lines.length ? { evidence: ev.lines } : {}),
              ...(text ? { instruction: text.slice(0, LIMITS.instruction) } : {}),
            },
            limit,
          );
          setGoal("");
        }}
      >
        <header className="border-b border-ink px-4 py-2.5">
          <Label>Challenge winner</Label>
        </header>
        <div className="space-y-3 p-4 text-sm">
          {!w || !ev ? (
            <p className="text-muted-foreground">
              Select a winner first. A challenge sends what was recorded about it and asks for three
              versions that try to beat it.
            </p>
          ) : (
            <>
              <p className="text-muted-foreground">
                Optional. Sends the evidence below about winner {VARIANT_LETTERS[w.variant]} of v
                {wIndex + 1} and returns three challengers. Your winner stays the winner until you
                change it.
              </p>
              <div>
                <Label className="text-muted-foreground">Evidence recorded in this browser</Label>
                {ev.lines.length ? (
                  <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-auto pl-5 font-mono text-xs">
                    {ev.lines.map((l) => (
                      <li key={l} className="break-words">
                        {l}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {!ev.has && (
                  <p
                    className={`mt-1 font-mono text-xs ${ask ? "text-signal" : ""}`}
                    role={ask ? "alert" : undefined}
                  >
                    No failed checks, scores or timed attempts are recorded for v{wIndex + 1}. State
                    a measurable goal below, or score and time the interfaces in Compare first.
                  </p>
                )}
              </div>
              <label className="block">
                <span className="label-mono">Measurable goal{ev.has ? " (optional)" : ""}</span>
                <input
                  className="field-line mt-1"
                  value={goal}
                  maxLength={LIMITS.instruction}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="for example: finish the task in under 30 seconds"
                />
              </label>
              <div
                role="radiogroup"
                aria-label="Request limit for this challenge"
                className="flex flex-wrap items-center gap-2"
              >
                <span className="label-mono">Request limit</span>
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={limit === n}
                    onClick={() => setLimit(n)}
                    className={`size-8 border font-mono text-xs ${limit === n ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink"}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p className="font-mono text-[11px] text-muted-foreground">
                {limit === 1
                  ? "One request: the challenge itself. No repair is attempted."
                  : `Up to ${limit} requests in total: the challenge, then a repair only while a new version fails its checks.`}{" "}
                It stops when the checks pass, when checks do not report, on an error, when you
                cancel, pause or leave this page, or at the cap ({left} left).
              </p>
              <button type="submit" className="btn-ink" disabled={blocked}>
                Challenge winner {VARIANT_LETTERS[w.variant]}
              </button>
            </>
          )}
          {status && (
            <p role="status" className="border-t border-rule pt-3 font-mono text-xs">
              {status}
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
