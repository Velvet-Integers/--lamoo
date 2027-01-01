import { useState } from "react";
import { Link, useHydrated } from "@tanstack/react-router";
import { CASES } from "@/lib/lab/daily/cases";
import {
  CONFIDENCE,
  EPOCH,
  EVIDENCE_LABEL,
  dailyInputs,
  recordKey,
  checkProposal,
  prettyDay,
  proposalTemplate,
  type Proposal,
} from "@/lib/lab/daily/engine";
import { clearBook, summary, useBook, useBookSaved } from "@/lib/lab/daily/records";
import { download, slug } from "@/lib/lab/csv";
import { FRAMES, frameByRole } from "@/lib/lab/gallery";
import { repo } from "@/lib/lab/native";
import { Arrow, Label, Mark } from "./Wordmark";

/** The compact home page entry: one tap to today's case, with a tiny spoiler-free preview. */
export function DailyTeaser({ today }: { today: string }) {
  const { def, params } = dailyInputs(today);
  const hydrated = useHydrated();
  const frame = FRAMES[frameByRole("observe")] ?? FRAMES[0];
  return (
    <Link
      to="/daily"
      data-testid="daily-teaser"
      data-ready={hydrated}
      aria-label={`Play today's challenge: ${def.title}. ${def.question(params)}`}
      className="group mt-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border border-terminal-rule bg-terminal px-2.5 py-2 text-terminal-foreground sm:gap-4 sm:px-3"
    >
      {frame && (
        <img
          src={frame.src}
          alt=""
          width={frame.width}
          height={frame.height}
          className="size-9 shrink-0 border border-terminal-rule object-cover sm:size-10"
        />
      )}
      <span className="min-w-0">
        <span className="block truncate font-mono text-[10px] uppercase tracking-[0.14em] text-terminal-muted sm:text-[11px]">
          What happens next? · {prettyDay(today)}
        </span>
        <span className="block truncate text-[14px] font-medium sm:text-[15px]">
          <span className="text-terminal-acid">{def.title}.</span>{" "}
          <span className="hidden text-terminal-muted sm:inline">{def.question(params)}</span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2 border border-terminal-acid px-2.5 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-terminal-acid group-hover:bg-terminal-acid group-hover:text-terminal">
        <span className="sm:hidden">Play today</span>
        <span className="hidden sm:inline">Play today's challenge</span>
        <Arrow />
      </span>
    </Link>
  );
}

export function DailyCatalogue({ currentId, today }: { currentId: string; today: string }) {
  const book = useBook();
  const featured = dailyInputs(today);
  const todays = featured.def.id;
  return (
    <section
      id="catalogue"
      aria-labelledby="catalogue-title"
      className="scroll-mt-20 border-t border-ink"
    >
      <div className="mx-auto max-w-[1180px] px-4 py-12 sm:px-8 lg:py-16">
        <div className="flex items-center gap-3">
          <Mark />
          <Label>Catalogue</Label>
        </div>
        <h2 id="catalogue-title" className="display-type mt-5 text-5xl sm:text-6xl">
          {CASES.length} cases.
          <br />
          Play any of them.
        </h2>
        <p className="mt-5 max-w-[60ch] text-lg leading-snug text-ink/80">
          A new challenge at midnight UTC, starting {prettyDay(EPOCH)}. The rules return with
          different inputs. Try any case below or change the conditions after your prediction.
        </p>
        <ol className="mt-8 border-t border-rule">
          {CASES.map((c, i) => {
            const params = c.id === todays ? featured.params : c.defaults;
            const played = book.entries[recordKey(c, params)]?.first;
            return (
              <li key={c.id} className="border-b border-rule">
                <Link
                  to="/daily"
                  search={c.id === todays ? { date: today } : { case: c.id }}
                  aria-current={c.id === currentId ? "true" : undefined}
                  className="group grid grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 py-4 hover:bg-paper-deep sm:grid-cols-[3rem_minmax(0,1fr)_auto] sm:px-2"
                >
                  <span className="font-mono text-[12px] text-muted-foreground">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xl font-bold tracking-[-0.03em] group-hover:text-signal sm:text-2xl">
                      {c.title}
                    </span>
                    <span className="mt-1 block text-[15px] leading-snug text-ink/75">
                      {c.question(params)}
                    </span>
                    <span className="label-mono mt-2 block text-muted-foreground">
                      {c.domain} · {EVIDENCE_LABEL[c.evidence]}
                      {c.id === todays ? " · Today" : ""}
                      {c.id === currentId ? " · Open now" : ""}
                    </span>
                  </span>
                  <span className="label-mono shrink-0 text-muted-foreground">
                    {played ? "Played" : <Arrow />}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

export function DailyRecord() {
  const book = useBook();
  const saved = useBookSaved();
  const s = summary(book);
  return (
    <section aria-labelledby="record-title" className="border-t border-rule bg-paper-deep">
      <div className="mx-auto grid max-w-[1180px] gap-8 px-4 py-12 sm:px-8 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <div className="flex items-center gap-3">
            <Mark />
            <Label>Your record</Label>
          </div>
          <h2 id="record-title" className="display-type mt-5 text-4xl sm:text-5xl">
            First attempts only.
          </h2>
          <p className="mt-4 max-w-[48ch] text-[15px] leading-relaxed text-ink/80">
            Kept in this browser and nowhere else. It is separate from your saved agents and from
            any wallet account, and it is never uploaded. Replays and variations you have already
            revealed are not counted.
          </p>
          {!saved && (
            <p role="status" className="mt-3 border border-signal px-3 py-2 font-mono text-[12px]">
              This browser refused to store the record, so it lasts for this visit only.
            </p>
          )}
        </div>
        <div>
          {s.played === 0 ? (
            <p className="border border-rule bg-card px-4 py-6 text-[15px] text-muted-foreground">
              No first attempts yet. Your first run of any case starts the record.
            </p>
          ) : (
            <>
              <dl className="grid grid-cols-3 border border-ink bg-card">
                {[
                  ["Played", String(s.played)],
                  ["Right", String(s.right)],
                  ["Stake", `${s.stake > 0 ? "+" : ""}${s.stake}`],
                ].map(([k, v]) => (
                  <div key={k} className="border-r border-rule px-3 py-4 last:border-r-0">
                    <dt className="label-mono text-muted-foreground">{k}</dt>
                    <dd className="mt-2 text-3xl font-bold tracking-[-0.04em] tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <table className="mt-4 w-full font-mono text-[12px]">
                <caption className="label-mono pb-2 text-left text-muted-foreground">
                  Right answers by stated confidence
                </caption>
                <tbody>
                  {s.levels.map((l) => (
                    <tr key={l.confidence} className="border-t border-rule">
                      <th scope="row" className="py-1.5 text-left font-normal">
                        {CONFIDENCE[l.confidence - 1]?.label}
                      </th>
                      <td className="py-1.5 text-right tabular-nums">
                        {l.played ? `${l.right} of ${l.played}` : "none yet"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button
                type="button"
                className="label-mono mt-4 underline underline-offset-4 hover:text-signal"
                onClick={() =>
                  window.confirm("Erase your first attempts from this browser?") && clearBook()
                }
              >
                Erase my record
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

const BLANK: Proposal = { title: "", question: "", expected: "", rule: "", source: "" };
export function DailyPropose() {
  const [p, setP] = useState<Proposal>(BLANK);
  const [error, setError] = useState("");
  const [made, setMade] = useState("");
  const set =
    (k: keyof Proposal) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setP({ ...p, [k]: e.target.value });
  const build = () => {
    const problem = checkProposal(p);
    setError(problem ?? "");
    if (problem) return setMade("");
    const text = proposalTemplate(p, repo);
    download(`case-proposal-${slug(p.title) || "untitled"}.md`, text, "text/markdown");
    setMade("Template downloaded. Attach it to a pull request as described inside.");
  };
  const fields: { k: keyof Proposal; label: string; long?: boolean; max: number }[] = [
    { k: "title", label: "Short title", max: 80 },
    { k: "question", label: "Question a player would see", long: true, max: 300 },
    { k: "expected", label: "Expected outcome for the standard inputs", max: 300 },
    { k: "rule", label: "The rule, in plain words", long: true, max: 600 },
    { k: "source", label: "Source link (https)", max: 300 },
  ];
  return (
    <section aria-labelledby="propose-title" className="border-t border-rule">
      <div className="mx-auto grid max-w-[1180px] gap-8 px-4 py-12 sm:px-8 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <div className="flex items-center gap-3">
            <Mark />
            <Label>Propose a case</Label>
          </div>
          <h2 id="propose-title" className="display-type mt-5 text-4xl sm:text-5xl">
            Know a rule that surprises people?
          </h2>
          <p className="mt-4 max-w-[48ch] text-[15px] leading-relaxed text-ink/80">
            Fill this in and download a template. Nothing is uploaded and nothing you type here
            runs. A case appears only after a maintainer has checked its rule against the source in
            the{" "}
            <a
              href={repo}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4 hover:text-signal"
            >
              public repository
            </a>
            .
          </p>
          <ol className="mt-4 list-decimal space-y-1 pl-5 text-[14px] leading-relaxed text-ink/80">
            <li>Download the template below.</li>
            <li>Add the case and its tests in a fork, following the steps in the file.</li>
            <li>Open a pull request and attach the template.</li>
          </ol>
        </div>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            build();
          }}
          className="grid gap-3"
        >
          {fields.map((f) => (
            <label key={f.k} className="block">
              <span className="label-mono text-muted-foreground">{f.label}</span>
              {f.long ? (
                <textarea
                  rows={3}
                  maxLength={f.max}
                  value={p[f.k]}
                  onChange={set(f.k)}
                  className="field-line mt-1.5"
                />
              ) : (
                <input
                  maxLength={f.max}
                  value={p[f.k]}
                  onChange={set(f.k)}
                  className="field-line mt-1.5 min-h-10"
                  inputMode={f.k === "source" ? "url" : "text"}
                />
              )}
            </label>
          ))}
          <button type="submit" className="btn-ink min-h-11 justify-self-start">
            Download template (.md)
          </button>
          <p role="alert" className="min-h-[1.2em] text-[13px] text-signal">
            {error}
          </p>
          <p aria-live="polite" className="min-h-[1.2em] text-[13px] text-ink/80">
            {made}
          </p>
        </form>
      </div>
    </section>
  );
}
