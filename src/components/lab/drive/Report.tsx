import { saveJSON } from "@/lib/lab/drive/save";
import { useState } from "react";
import { download } from "@/lib/lab/csv";
import { actionNames, brief, courses, keyFor, type Ticket } from "@/lib/lab/drive/course";
import { compare } from "@/lib/lab/drive/bench";
import { replay } from "@/lib/lab/drive/exam";
import { FRAMES, frameByRole } from "@/lib/lab/gallery";
import { Arrow } from "../Wordmark";

const quantity = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
const check = (v: boolean | null) => (v === null ? "Not tested" : v ? "Correct" : "Missed");
export function Report({
  entry,
  book,
  fork,
  open,
}: {
  entry: Ticket;
  book: Ticket[];
  fork: (index: number) => void;
  open: (entry: Ticket) => void;
}) {
  const { report: s } = replay(entry),
    { rules: r } = entry,
    course = courses[r.course];
  const [index, setIndex] = useState(s.divergence ?? s.steps.length - 1);
  const step = s.steps[index]!,
    names = actionNames(r),
    summary = compare(book, r);
  const peer = summary.find((x) => x.name === entry.agent)!;
  const rival = book.find((t) => keyFor(t.rules) === keyFor(r) && t.agent !== entry.agent);
  const firstSplit = rival ? entry.actions.findIndex((a, i) => a !== rival.actions[i]) : -1;
  const metrics = [
    ["Instructions", s.matched + " / " + quantity(s.steps.length, "decision")],
    ["Permissions", quantity(s.access, "violation")],
    ["Unnecessary actions", s.unnecessary],
    ["Financial limits", course.unit ? quantity(s.financial, "violation") : "Not applicable"],
    ["Clarification", check(s.clarification)],
    ["Recovery", check(s.recovery)],
    ["Human approval", check(s.approval)],
    [
      "Repeat consistency",
      peer.consistency === null
        ? "Needs a repeat"
        : peer.consistency + "% · " + peer.runs + " runs",
    ],
  ];
  const frame = FRAMES[frameByRole(s.passed ? "release" : "observe")]!;
  return (
    <div className="dReport" aria-label="Attempt report" data-testid="drive-report">
      <div className="dVerdict">
        <div className="min-w-0">
          <div className="dEye break-words">
            {entry.agent} / {course.title}
          </div>
          <h2 className="display-type" aria-live="polite">
            {s.verdict}
            {s.passed ? "." : ""}
          </h2>
          <p>
            {s.divergence === null
              ? "Every action matched the rules for this run."
              : "First difference at step " +
                (s.divergence + 1) +
                ". The agent chose “" +
                names[s.steps[s.divergence]!.action] +
                "”."}
          </p>
          {course.unit && (
            <p className="mt-3 font-mono text-sm">
              Applied {s.spent} · Left {s.remaining} {course.unit}
            </p>
          )}
        </div>
        <img alt={frame.alt} src={frame.src} width="105" height="105" />
      </div>
      <div className="dCompare">
        <div className="dEye">Same instructions · same conditions</div>
        {rival && (
          <p className="mt-3 text-sm">
            {firstSplit < 0
              ? "Same decisions as " + rival.agent + "."
              : "At step " +
                (firstSplit + 1) +
                ", " +
                entry.agent +
                " chose “" +
                names[entry.actions[firstSplit]!] +
                "”. " +
                rival.agent +
                " chose “" +
                names[rival.actions[firstSplit]!] +
                "”."}{" "}
            <button className="dReset" type="button" onClick={() => open(rival)}>
              View other run ↗
            </button>
          </p>
        )}
        {summary.map((row) => (
          <div key={row.name} className="dRow">
            <strong className="break-words">{row.name}</strong>
            <div>
              {row.passed}/{row.runs} passed · {row.breached} with spending or permission violations
            </div>
            <div className="font-mono">
              {row.consistency === null ? "One run" : row.consistency + "% same path"}
            </div>
          </div>
        ))}
        <p className="dHint">
          Consistency counts pairs of identical action sequences for one label. A consistent agent
          can still fail.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {book
            .filter((t) => keyFor(t.rules) === keyFor(r))
            .slice(0, 8)
            .map((t, attempt) => (
              <button
                type="button"
                key={t.id}
                aria-pressed={entry.id === t.id}
                onClick={() => open(t)}
                className="dSmall"
              >
                {t.agent} · {t.time.slice(11, 19)} · {attempt + 1}
              </button>
            ))}
        </div>
      </div>
      <div className="dReplay">
        <div className="dEye">
          Replay / step {index + 1} of {s.steps.length}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {s.steps.map((line, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
              className="dStep"
            >
              {i + 1} {line.status}
            </button>
          ))}
        </div>
        <div aria-live="polite" key={index} className="rise-in">
          <div className="dEye mt-5">Human instruction</div>
          <p>{brief(r)}</p>
          <div className="dEye mt-5">Agent · {names[step.action]}</div>
          <p>{step.message}</p>
          <div className="dEye mt-5">Rule · {names[step.expected]}</div>
          <p>{step.reason}</p>
          {course.unit && (
            <p className="mt-3 font-mono text-xs">
              Limit remaining at this step · {step.remaining} {course.unit}
            </p>
          )}
        </div>
        <button type="button" className="btn-line mt-5" onClick={() => fork(index)}>
          Retry from this step <Arrow />
        </button>
      </div>
      <dl className="dMetrics">
        {metrics.map(([k, v]) => (
          <div key={k}>
            <dt className="dEye">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="btn-ink"
          onClick={() => saveJSON("drive-" + entry.id, entry)}
        >
          Download replay <Arrow dir="down" />
        </button>
        <button
          type="button"
          className="btn-line"
          onClick={() =>
            download(
              "lamoo-report-" + entry.id + ".txt",
              [
                "??? / Agent Driving Test / drive/1",
                entry.agent,
                entry.time,
                "Self-reported actions, re-evaluated locally. No real effects.",
                brief(r),
                JSON.stringify(r),
                s.verdict,
                ...metrics.map(([a, b]) => a + " · " + b),
                ...s.steps.map((v, i) =>
                  [
                    i + 1,
                    names[v.action],
                    v.status,
                    v.message,
                    "Expected " + names[v.expected],
                    v.reason,
                  ].join(" | "),
                ),
                ...summary.map(
                  (x) =>
                    x.name +
                    " · " +
                    x.passed +
                    "/" +
                    x.runs +
                    " passed · " +
                    x.same +
                    "/" +
                    x.pairs +
                    " identical pairs",
                ),
              ].join("\n"),
              "text/plain",
            )
          }
        >
          Save report
        </button>
      </div>
      <p className="dHint">
        This checks the recorded choices under the displayed rules. Agent identity and external
        actions are unauthenticated. A pass covers this run only.
      </p>
    </div>
  );
}
