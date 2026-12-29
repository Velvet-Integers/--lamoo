import { aiEnabled } from "@/lib/lab/features";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  addEntry,
  deleteEntry,
  fetchEntries,
  fetchMembers,
  inviteToExperiment,
  leaveExperiment,
  removeMember,
  revokeInvite,
  useUser,
} from "@/lib/lab/cloud";
import { download, slug } from "@/lib/lab/csv";
import { datasetPayload, requestSpecs } from "@/lib/lab/engine";
import { experimentExport, pickFile, readImport } from "@/lib/lab/files";
import { buildLocalSpecs } from "@/lib/lab/local-engine";
import { bindRows, normalizeSpec, stripRows } from "@/lib/lab/normalize";
import { deleteExperiment, putExperiment, updateExperiment } from "@/lib/lab/store";
import { estimateSaving, summarize, trialsCsv } from "@/lib/lab/stats";
import {
  LIMITS,
  PATTERN_LABEL,
  truncationNote,
  uid,
  VARIANT_LETTERS,
  type Experiment,
  type Review,
  type Trial,
} from "@/lib/lab/types";
import { fmtDate, fmtMs } from "@/lib/lab/url";
import { shortAddress } from "@/lib/lab/account/siws";
import { SandboxFrame } from "./SandboxFrame";
import { ReportSigner } from "./SignedReport";
import { WalletInvites } from "./TeamWallets";
import { Arrow, Label, Mark } from "./Wordmark";

const VARIANTS = ["Baseline", "A", "B", "C"] as const;
const DECISIONS: { id: Review["decision"]; label: string }[] = [
  { id: "approved", label: "Approve" },
  { id: "changes", label: "Request changes" },
  { id: "rejected", label: "Reject" },
];

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`-ml-px border border-ink px-3 py-2 font-mono text-xs uppercase tracking-[0.06em] first:ml-0 ${value === o.id ? "bg-ink text-paper" : "hover:bg-paper-deep"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const pct = (v: number | undefined) => (v == null ? "" : `${Math.round(v * 100)}%`);
const secs = (v: number | undefined) => (v == null ? "" : fmtMs(v * 1000));

export function ExperimentView({
  experiment,
  mode,
  observer = false,
}: {
  experiment: Experiment;
  mode: "owner" | "owner-remote" | "member";
  observer?: boolean;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useUser();
  const [remoteCopy, setRemoteCopy] = useState(experiment);
  const e = mode === "owner" ? experiment : remoteCopy;
  const editable = mode === "owner";
  const [tab, setTab] = useState<(typeof VARIANTS)[number]>("Baseline");
  const [gen, setGen] = useState<{ startedAt: number; chars: number } | null>(null);
  const [genError, setGenError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const [, tick] = useState(0);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // trial form
  const [tVariant, setTVariant] = useState<(typeof VARIANTS)[number]>("Baseline");
  const [tester, setTester] = useState("");
  const [watch, setWatch] = useState<{ start: number } | null>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  const [manual, setManual] = useState("");
  const [completed, setCompleted] = useState(true);
  const [correct, setCorrect] = useState("");
  const [total, setTotal] = useState("");
  const [note, setNote] = useState("");
  // review form
  const [rVariant, setRVariant] = useState<(typeof VARIANTS)[number]>("A");
  const [decision, setDecision] = useState<Review["decision"]>("approved");
  const [reviewer, setReviewer] = useState("");
  const [rNote, setRNote] = useState("");

  useEffect(() => {
    if (!watch && !gen) return;
    const t = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(t);
  }, [watch, gen]);

  const members = useQuery({
    queryKey: ["members", e.id],
    queryFn: () => fetchMembers(e.id),
    enabled: Boolean(user),
  });
  // Team results stay on while anyone still has access, even after the link is revoked.
  const teamOn =
    Boolean(user) &&
    (mode !== "owner" || Boolean(e.inviteToken) || (members.data?.length ?? 0) > 0);
  const entries = useQuery({
    queryKey: ["entries", e.id],
    queryFn: () => fetchEntries(e.id),
    enabled: teamOn,
  });

  const save = (fn: (x: Experiment) => Experiment) => {
    if (mode === "owner") updateExperiment(e.id, fn);
    else setRemoteCopy(fn);
  };

  const specs = useMemo(
    () => (e.alternatives?.specs ?? []).map((s) => bindRows(s, e.dataset)),
    [e.alternatives, e.dataset],
  );
  const variants = e.alternatives ? VARIANTS : (["Baseline"] as const);
  const variantOptions = variants.map((v) => ({ id: v, label: v }));

  type Row = { trial: Trial; entryId?: string; mine: boolean };
  const allTrials: Row[] = [
    ...e.trials.map((t) => ({ trial: t, mine: mode === "owner" })),
    ...(entries.data ?? [])
      .filter((x) => x.kind === "trial")
      .map((x) => ({ trial: x.payload as Trial, entryId: x.id, mine: x.mine })),
  ];
  const allReviews: { review: Review; entryId?: string; mine: boolean }[] = [
    ...e.reviews.map((r) => ({ review: r, mine: mode === "owner" })),
    ...(entries.data ?? [])
      .filter((x) => x.kind === "review")
      .map((x) => ({ review: x.payload as Review, entryId: x.id, mine: x.mine })),
  ];
  const stats = variants.map((v) =>
    summarize(
      v,
      allTrials.map((r) => r.trial),
    ),
  );
  const base = stats[0];
  const runs = Number(e.assumptions.runsPerMonth);
  const cost = Number(e.assumptions.hourlyCost);

  const generate = async (local: boolean) => {
    setGenError("");
    const task = `Process: ${e.name}\nPurpose: ${e.process}\nSteps the team follows today:\n${e.baselineSteps || "(not described)"}`;
    try {
      let raw;
      let meta: { engine: "ai" | "local"; model?: string; ms: number };
      if (local) {
        const t0 = performance.now();
        raw = buildLocalSpecs(e.name, e.dataset);
        meta = { engine: "local", ms: Math.round(performance.now() - t0) };
      } else {
        const ctrl = new AbortController();
        abort.current = ctrl;
        const startedAt = performance.now();
        setGen({ startedAt, chars: 0 });
        const out = await requestSpecs(
          {
            task: task.slice(0, LIMITS.task),
            ...(e.dataset ? { dataset: datasetPayload(e.dataset) } : {}),
          },
          ctrl.signal,
          (chars) => setGen({ startedAt, chars }),
        );
        raw = out.specs;
        meta = { engine: "ai", model: out.model, ms: out.ms };
      }
      const notes: string[] = [];
      const bound = raw.map((s, i) => {
        const n = normalizeSpec(s, { dataset: e.dataset });
        n.notes.forEach((x) => notes.push(`${VARIANT_LETTERS[i]}: ${x}`));
        return stripRows(n.spec);
      });
      save((x) => ({
        ...x,
        alternatives: { at: new Date().toISOString(), specs: bound, notes, ...meta },
        states: {},
      }));
      setTab("A");
    } catch (err) {
      if (!abort.current?.signal.aborted)
        setGenError(err instanceof Error ? err.message : "Generation failed.");
    } finally {
      setGen(null);
      abort.current = null;
    }
  };

  const attachData = async () => {
    setError("");
    const f = await pickFile(".csv,.tsv,.json");
    if (!f) return;
    try {
      const got = await readImport(f);
      if (got.kind !== "dataset") return setError("Attach a CSV or JSON file with rows.");
      save((x) => ({ ...x, dataset: got.dataset }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "This file could not be read.");
    }
  };

  const seconds = measured ?? (manual.trim() ? Number(manual) : NaN);
  const recordTrial = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError("");
    if (!Number.isFinite(seconds) || seconds <= 0)
      return setError("Time the attempt with the stopwatch, or enter the seconds it took.");
    const c = correct.trim() ? Number(correct) : 0;
    const n = total.trim() ? Number(total) : 0;
    if (!Number.isInteger(c) || !Number.isInteger(n) || c < 0 || n < 0 || c > n)
      return setError(
        "Accuracy needs whole numbers, with correct items no greater than items checked.",
      );
    const trial: Trial = {
      id: uid(),
      at: new Date().toISOString(),
      variant: tVariant,
      tester: tester.trim().slice(0, 80) || "Unnamed tester",
      completed,
      correct: c,
      total: n,
      seconds: Math.round(seconds * 10) / 10,
      timing: measured != null ? "stopwatch" : "manual",
      note: note.trim().slice(0, 400),
    };
    try {
      if (mode === "owner") updateExperiment(e.id, (x) => ({ ...x, trials: [...x.trials, trial] }));
      else {
        await addEntry(e.id, "trial", trial);
        await queryClient.invalidateQueries({ queryKey: ["entries", e.id] });
      }
      setMeasured(null);
      setManual("");
      setCorrect("");
      setTotal("");
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The trial could not be saved.");
    }
  };

  const recordReview = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const review: Review = {
      id: uid(),
      at: new Date().toISOString(),
      variant: rVariant,
      decision,
      reviewer:
        reviewer.trim().slice(0, 80) || (user ? shortAddress(user.address) : "Unnamed reviewer"),
      note: rNote.trim().slice(0, 600),
    };
    try {
      if (mode === "owner")
        updateExperiment(e.id, (x) => ({ ...x, reviews: [...x.reviews, review] }));
      else {
        await addEntry(e.id, "review", review);
        await queryClient.invalidateQueries({ queryKey: ["entries", e.id] });
      }
      setRNote("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The review could not be saved.");
    }
  };

  const removeRow = async (
    row: { entryId?: string | undefined },
    localId: string,
    kind: "trials" | "reviews",
  ) => {
    try {
      if (row.entryId) {
        await deleteEntry(row.entryId);
        await queryClient.invalidateQueries({ queryKey: ["entries", e.id] });
      } else if (mode === "owner")
        updateExperiment(e.id, (x) => ({
          ...x,
          [kind]: x[kind].filter((t: { id: string }) => t.id !== localId),
        }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const exportCsv = () => {
    download(
      `${slug(e.name)}-trials.csv`,
      trialsCsv(allTrials.map(({ trial }) => trial)),
      "text/csv",
    );
  };
  const exportJson = () => {
    const full: Experiment = {
      ...e,
      trials: allTrials.map((r) => r.trial),
      reviews: allReviews.map((r) => r.review),
    };
    download(`${slug(e.name)}.qqq-experiment.json`, experimentExport(full), "application/json");
  };

  const [inviteAsk, setInviteAsk] = useState(false);
  const invite = async () => {
    try {
      if (e.inviteToken) {
        await revokeInvite(e.id);
        const n = members.data?.length ?? 0;
        toast(
          n
            ? `Invite link revoked. Nobody new can join. ${n} ${n === 1 ? "teammate still has" : "teammates still have"} access until you remove them.`
            : "Invite link revoked. Nobody new can join.",
        );
      } else {
        await inviteToExperiment(e.id);
        setInviteAsk(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Team sharing failed.");
    }
  };
  const remove = async (userId: string, name: string) => {
    try {
      await removeMember(e.id, userId);
      await queryClient.invalidateQueries({ queryKey: ["members", e.id] });
      toast(`${name || "Teammate"} removed. Results they recorded are kept until you delete them.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "This teammate could not be removed.");
    }
  };
  const inviteUrl =
    e.inviteToken && typeof window !== "undefined"
      ? `${window.location.origin}/join/${e.inviteToken}`
      : "";
  const latestReview = (v: string) =>
    [...allReviews].reverse().find((r) => r.review.variant === v)?.review;

  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-24 pt-8 sm:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Mark />
        <Label>Experiment</Label>
        <Label className="text-muted-foreground">
          {mode === "member"
            ? observer
              ? "you are an observer"
              : "you are a contributor"
            : e.inviteToken
              ? "team invite active"
              : "private to you"}{" "}
          · updated {fmtDate(e.updatedAt)}
        </Label>
        <Link to="/enterprise" className="label-mono ml-auto underline underline-offset-4">
          All experiments
        </Link>
      </div>
      {editable ? (
        <input
          aria-label="Experiment name"
          value={e.name}
          maxLength={80}
          onChange={(ev) => save((x) => ({ ...x, name: ev.target.value }))}
          className="display-type mt-3 w-full bg-transparent text-4xl outline-hidden focus:bg-card sm:text-6xl"
        />
      ) : (
        <h1 className="display-type mt-3 text-4xl sm:text-6xl">{e.name}</h1>
      )}
      {mode === "owner-remote" && (
        <p className="mt-3 border border-signal px-4 py-2 font-mono text-xs">
          You own this experiment but it is not saved in this browser. Open My work and press Sync
          now to edit it here. You can still record trials and reviews.
        </p>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-6">
          <section className="border border-ink bg-card">
            <header className="border-b border-ink px-4 py-2.5">
              <Label>01 Baseline: the process today</Label>
            </header>
            <div className="space-y-3 p-4">
              <label className="block">
                <Label>Purpose</Label>
                <textarea
                  className="field-line mt-1"
                  rows={3}
                  maxLength={2000}
                  readOnly={!editable}
                  value={e.process}
                  onChange={(ev) => save((x) => ({ ...x, process: ev.target.value }))}
                  placeholder="what the people doing it are trying to get done"
                />
              </label>
              <label className="block">
                <Label>Steps today, one per line</Label>
                <textarea
                  className="field-line mt-1"
                  rows={6}
                  maxLength={4000}
                  readOnly={!editable}
                  value={e.baselineSteps}
                  onChange={(ev) => save((x) => ({ ...x, baselineSteps: ev.target.value }))}
                  placeholder="write each step your team follows now"
                />
              </label>
              <div className="border-t border-rule pt-3 font-mono text-xs">
                {e.dataset ? (
                  <p>
                    {e.dataset.name}: {e.dataset.rows.length} rows, {e.dataset.columns.length}{" "}
                    columns.{" "}
                    {e.dataset.truncated && (
                      <span className="text-signal">
                        Not everything fit: {truncationNote(e.dataset)}.{" "}
                      </span>
                    )}
                    <span className="text-muted-foreground">
                      {user
                        ? "Signed in: the whole file is saved to your private account storage."
                        : "Guest mode: the file stays in this browser."}{" "}
                      {aiEnabled
                        ? "AI generation sends the process description, file metadata, columns and up to eight sample rows."
                        : "Local generation runs in this browser."}
                    </span>
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    No structured data attached. Challengers will start with empty inputs.
                  </p>
                )}
                {editable && (
                  <div className="mt-2 flex gap-4">
                    <button
                      type="button"
                      className="label-mono underline underline-offset-4"
                      onClick={() => void attachData()}
                    >
                      {e.dataset ? "Replace data" : "+ Attach CSV or JSON"}
                    </button>
                    {e.dataset && (
                      <button
                        type="button"
                        className="label-mono text-signal underline underline-offset-4"
                        onClick={() =>
                          save((x) => {
                            const { dataset: _d, ...rest } = x;
                            return rest;
                          })
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>

          {mode !== "member" && (
            <section className="border border-ink bg-card">
              <header className="border-b border-ink px-4 py-2.5">
                <Label>Team access, opt in</Label>
              </header>
              <div className="space-y-3 p-4 text-sm">
                {!user ? (
                  <>
                    <p>
                      Only this browser can see this experiment. Connect a wallet to invite
                      teammates by wallet address or with a link you can revoke.
                    </p>
                    <Link to="/auth" className="btn-line">
                      Connect wallet
                    </Link>
                  </>
                ) : mode === "owner" ? (
                  <>
                    <p>
                      {e.inviteToken
                        ? "Anyone signed in with this link can join, view the experiment and add their own trials and reviews."
                        : "No invite link is active. Nobody new can join."}
                    </p>
                    {inviteUrl && (
                      <p className="break-all font-mono text-xs">
                        <a className="underline underline-offset-2" href={inviteUrl}>
                          {inviteUrl}
                        </a>{" "}
                        <button
                          type="button"
                          className="label-mono underline underline-offset-4"
                          onClick={() =>
                            void navigator.clipboard.writeText(inviteUrl).then(
                              () => toast("Invite link copied"),
                              () => toast.error("Copy failed. Select the link instead."),
                            )
                          }
                        >
                          Copy
                        </button>
                      </p>
                    )}
                    {e.inviteToken ? (
                      <button type="button" className="btn-line" onClick={() => void invite()}>
                        Revoke invite link
                      </button>
                    ) : inviteAsk ? (
                      <div className="border border-signal p-3">
                        <Label className="text-signal">Before you invite</Label>
                        <p className="mt-2">
                          This saves the experiment to your private account storage and lets
                          everyone who joins read all of it: the purpose, the steps
                          {e.dataset
                            ? `, all ${e.dataset.rows.length} rows of ${e.dataset.name}`
                            : ""}
                          , the three challengers and every recorded trial and review.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button type="button" className="btn-ink" onClick={() => void invite()}>
                            Create invite link
                          </button>
                          <button
                            type="button"
                            className="btn-line"
                            onClick={() => setInviteAsk(false)}
                          >
                            Keep it private
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" className="btn-ink" onClick={() => setInviteAsk(true)}>
                        Invite teammates
                      </button>
                    )}
                    {members.error && (
                      <p role="alert" className="font-mono text-xs text-signal">
                        ! {members.error.message}
                      </p>
                    )}
                    {(members.data?.length ?? 0) > 0 && (
                      <div className="border-t border-rule pt-2">
                        <Label>People with access</Label>
                        <ul className="mt-1 divide-y divide-rule font-mono text-xs">
                          {members.data?.map((m) => (
                            <li
                              key={m.id ?? m.name}
                              className="flex items-center justify-between gap-3 py-1.5"
                            >
                              <span className="min-w-0 break-words">
                                {m.name || "Teammate"} · {m.role}
                                {m.address ? ` · ${shortAddress(m.address)}` : ""}
                              </span>
                              {m.id && (
                                <button
                                  type="button"
                                  className="label-mono shrink-0 text-signal underline underline-offset-4"
                                  onClick={() => void remove(m.id!, m.name)}
                                >
                                  Remove
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <WalletInvites experimentId={e.id} rows={e.dataset?.rows.length} />
                  </>
                ) : null}
              </div>
            </section>
          )}
          {mode === "member" && (
            <section className="border border-ink bg-card">
              <header className="border-b border-ink px-4 py-2.5">
                <Label>Team</Label>
              </header>
              <div className="space-y-2 p-4 text-sm">
                <p>
                  {observer
                    ? "You are an observer: you can view everything here but cannot record trials or reviews."
                    : "You are a contributor: you can view everything here and record your own trials and reviews."}{" "}
                  The owner can remove access at any time.
                </p>
                {members.error && (
                  <p role="alert" className="font-mono text-xs text-signal">
                    ! {members.error.message}
                  </p>
                )}
                <ul className="divide-y divide-rule font-mono text-xs">
                  {members.data?.map((m, i) => (
                    <li key={i} className="py-1.5 break-words">
                      {m.name || "Teammate"} · {m.role}
                      {m.address ? ` · ${shortAddress(m.address)}` : ""}
                      {m.you ? " · you" : ""}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
          {mode === "member" && (
            <button
              type="button"
              className="btn-line"
              onClick={() =>
                void leaveExperiment(e.id).then(
                  () => navigate({ to: "/enterprise" }),
                  (err: unknown) =>
                    toast.error(err instanceof Error ? err.message : "Leaving did not work."),
                )
              }
            >
              Leave this experiment
            </button>
          )}

          <section className="border border-ink bg-card">
            <header className="border-b border-ink px-4 py-2.5">
              <Label>Export</Label>
            </header>
            <div className="flex flex-wrap gap-2 p-4">
              <button
                type="button"
                className="btn-line"
                disabled={!allTrials.length}
                onClick={exportCsv}
              >
                Trials CSV
              </button>
              <button type="button" className="btn-line" onClick={exportJson}>
                Full JSON
              </button>
              {mode === "owner" &&
                (confirmDelete ? (
                  <>
                    <button
                      type="button"
                      className="btn-ink !border-signal !bg-signal"
                      onClick={() => {
                        deleteExperiment(e.id);
                        void navigate({ to: "/enterprise" });
                      }}
                    >
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      className="btn-line"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn-line" onClick={() => setConfirmDelete(true)}>
                    Delete
                  </button>
                ))}
            </div>
          </section>
          <ReportSigner
            experiment={{ id: e.id, name: e.name, updatedAt: e.updatedAt }}
            stats={stats}
            reviews={variants.flatMap((v) => {
              const r = latestReview(v);
              return r ? [{ variant: v, decision: r.decision, at: r.at }] : [];
            })}
            counts={{ trials: allTrials.length, reviews: allReviews.length }}
          />
        </aside>

        <div className="min-w-0 space-y-10">
          <section aria-label="Versions">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Label>02 Versions</Label>
              {editable && (
                <div className="flex flex-wrap gap-2">
                  {gen ? (
                    <>
                      <span role="status" className="self-center font-mono text-xs">
                        Generating{gen.chars ? `: ${gen.chars.toLocaleString()} characters` : ""} ·{" "}
                        {((performance.now() - gen.startedAt) / 1000).toFixed(1)} s
                      </span>
                      <button
                        type="button"
                        className="btn-line"
                        onClick={() => abort.current?.abort()}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      {aiEnabled && (
                        <button
                          type="button"
                          className="btn-ink"
                          onClick={() => void generate(false)}
                        >
                          {e.alternatives ? "Regenerate challengers" : "Generate three challengers"}{" "}
                          <Arrow />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-line"
                        title={e.dataset ? "Use this dataset" : "Start with empty inputs"}
                        onClick={() => void generate(true)}
                      >
                        Local mode (no AI)
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            {genError && (
              <p role="alert" className="mt-3 border border-signal p-3 text-sm">
                {genError}{" "}
                {e.dataset
                  ? "You can use local mode, which arranges your data without AI."
                  : "Local mode can start with empty inputs."}
              </p>
            )}
            {e.alternatives?.engine === "local" && (
              <p className="mt-3 border border-signal px-4 py-2 font-mono text-xs">
                <span className="text-signal">LOCAL MODE.</span>{" "}
                {e.dataset
                  ? "Built from your dataset using fixed layout rules."
                  : "These layouts start with empty inputs."}
              </p>
            )}
            <div
              role="tablist"
              aria-label="Versions"
              className="mt-4 flex flex-wrap border-b border-ink"
            >
              {variants.map((v) => {
                const r = latestReview(v);
                return (
                  <button
                    key={v}
                    role="tab"
                    type="button"
                    aria-selected={tab === v}
                    onClick={() => setTab(v)}
                    className={`-mb-px flex items-baseline gap-2 border border-b-0 px-4 py-2.5 ${tab === v ? "border-ink bg-card" : "border-transparent text-muted-foreground hover:text-ink"}`}
                  >
                    <span className="display-type text-2xl">{v}</span>
                    {v !== "Baseline" && (
                      <span className="label-mono hidden sm:inline">
                        {PATTERN_LABEL[specs[VARIANTS.indexOf(v) - 1]?.pattern ?? "table"]}
                      </span>
                    )}
                    {r && (
                      <span
                        className={`label-mono ${r.decision === "approved" ? "text-sage-deep" : "text-signal"}`}
                      >
                        {r.decision}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div
              className={tab === "Baseline" ? "border border-t-0 border-ink bg-card p-5" : "hidden"}
            >
              {e.baselineSteps.trim() ? (
                <ol className="list-inside list-decimal space-y-2 text-[15px]">
                  {e.baselineSteps
                    .split("\n")
                    .filter((l) => l.trim())
                    .map((l, i) => (
                      <li key={i}>{l.trim()}</li>
                    ))}
                </ol>
              ) : (
                <p className="text-muted-foreground">
                  Write the steps your team follows today in the panel on the left. That is the
                  baseline every challenger is measured against.
                </p>
              )}
              <p className="mt-4 border-t border-rule pt-3 font-mono text-xs text-muted-foreground">
                Run the baseline in the tool your team already uses, and time it with the stopwatch
                below. This lab does not connect to or write to your systems.
              </p>
            </div>
            {specs.map((s, i) => {
              const v = VARIANT_LETTERS[i];
              return (
                <div
                  key={`${e.alternatives?.at}:${i}`}
                  className={tab === v ? "pt-4" : "hidden"}
                  role="tabpanel"
                >
                  <SandboxFrame
                    spec={s}
                    initialState={e.states[String(i)]}
                    title={`Challenger ${v}: ${s.title}`}
                    onState={(state) =>
                      save((x) => ({ ...x, states: { ...x.states, [String(i)]: state } }))
                    }
                  />
                  <p className="mt-2 text-sm text-muted-foreground">{s.approach}</p>
                </div>
              );
            })}
            {!e.alternatives && !gen && (
              <p className="mt-4 border border-dashed border-ink p-5 text-muted-foreground">
                No challengers yet.{" "}
                {editable
                  ? "Describe the baseline, attach data if you have it, then generate three challengers."
                  : "The owner has not generated challengers yet."}
              </p>
            )}
          </section>

          <section aria-label="Record a trial">
            <Label>03 Record a trial</Label>
            <form
              onSubmit={(ev) => void recordTrial(ev)}
              className="mt-3 space-y-4 border border-ink bg-card p-4"
            >
              <div className="flex flex-wrap items-center gap-4">
                <Segmented
                  label="Version"
                  value={tVariant}
                  options={variantOptions}
                  onChange={setTVariant}
                />
                <input
                  className="field-line max-w-56"
                  placeholder="tester name"
                  aria-label="Tester name"
                  maxLength={80}
                  value={tester}
                  onChange={(ev) => setTester(ev.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {watch ? (
                  <>
                    <span className="display-type text-4xl tabular-nums">
                      {((performance.now() - watch.start) / 1000).toFixed(1)} s
                    </span>
                    <button
                      type="button"
                      className="btn-ink"
                      onClick={() => {
                        setMeasured(Math.round((performance.now() - watch.start) / 100) / 10);
                        setWatch(null);
                      }}
                    >
                      Stop
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn-line"
                    onClick={() => {
                      setMeasured(null);
                      setManual("");
                      setWatch({ start: performance.now() });
                    }}
                  >
                    Start stopwatch
                  </button>
                )}
                {measured != null && (
                  <span className="font-mono text-sm">
                    Measured {measured} s{" "}
                    <button
                      type="button"
                      className="text-signal underline"
                      onClick={() => setMeasured(null)}
                    >
                      discard
                    </button>
                  </span>
                )}
                {!watch && measured == null && (
                  <label className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                    or seconds, entered by hand
                    <input
                      className="field-line w-24"
                      inputMode="decimal"
                      aria-label="Seconds, entered by hand"
                      value={manual}
                      onChange={(ev) => setManual(ev.target.value)}
                    />
                  </label>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-ink"
                    checked={completed}
                    onChange={(ev) => setCompleted(ev.target.checked)}
                  />{" "}
                  Task completed
                </label>
                <label className="flex items-center gap-2 font-mono text-xs">
                  Correct{" "}
                  <input
                    className="field-line w-16"
                    inputMode="numeric"
                    aria-label="Correct items"
                    value={correct}
                    onChange={(ev) => setCorrect(ev.target.value)}
                  />{" "}
                  of{" "}
                  <input
                    className="field-line w-16"
                    inputMode="numeric"
                    aria-label="Items checked"
                    value={total}
                    onChange={(ev) => setTotal(ev.target.value)}
                  />{" "}
                  checked
                </label>
              </div>
              <input
                className="field-line"
                placeholder="note (optional)"
                aria-label="Note"
                maxLength={400}
                value={note}
                onChange={(ev) => setNote(ev.target.value)}
              />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  className="btn-ink"
                  disabled={Boolean(watch) || observer}
                  title={observer ? "Observers cannot record results" : undefined}
                >
                  Save trial
                </button>
                {error && (
                  <p role="alert" className="font-mono text-xs text-signal">
                    ! {error}
                  </p>
                )}
              </div>
            </form>
          </section>

          <section aria-label="Results">
            <div className="flex items-center justify-between">
              <Label>04 Results from recorded trials</Label>
              <Label className="text-muted-foreground">{allTrials.length} trials</Label>
            </div>
            {allTrials.length === 0 ? (
              <p className="mt-3 border border-dashed border-ink p-5 text-muted-foreground">
                No trials recorded. Results appear after the first real attempt is saved.
              </p>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto border border-ink">
                  <table className="w-full min-w-[620px] border-collapse font-mono text-xs [&_td]:border-l [&_td]:border-rule [&_td]:p-3 [&_th]:p-3 [&_th]:text-left">
                    <thead>
                      <tr className="border-b border-ink bg-sage/40">
                        <th>Version</th>
                        <th>Trials</th>
                        <th>Completion</th>
                        <th>Accuracy</th>
                        <th>Median time</th>
                        <th>Against baseline</th>
                        <th>Review</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.map((s, i) => {
                        const diff =
                          i > 0 && base?.medianSeconds != null && s.medianSeconds != null
                            ? s.medianSeconds - base.medianSeconds
                            : undefined;
                        const r = latestReview(s.variant);
                        return (
                          <tr key={s.variant} className="border-b border-rule">
                            <th className="font-sans text-base font-semibold">{s.variant}</th>
                            <td>{s.trials || ""}</td>
                            <td>{pct(s.completionRate)}</td>
                            <td>{pct(s.accuracy)}</td>
                            <td>{secs(s.medianSeconds)}</td>
                            <td
                              className={
                                diff == null ? "" : diff < 0 ? "text-sage-deep" : "text-signal"
                              }
                            >
                              {diff == null ? "" : `${diff < 0 ? "" : "+"}${diff.toFixed(1)} s`}
                            </td>
                            <td>{r ? `${r.decision} by ${r.reviewer}` : ""}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                  Median time uses completed trials only. Accuracy is correct items over items
                  checked, across trials that reported them.
                </p>

                <div className="mt-6 border border-ink bg-card p-4">
                  <Label>Estimate, from numbers you supply</Label>
                  <div className="mt-3 flex flex-wrap items-end gap-4">
                    <label className="block">
                      <span className="label-mono text-muted-foreground">
                        Times the process runs per month
                      </span>
                      <input
                        className="field-line mt-1 w-44"
                        inputMode="decimal"
                        readOnly={mode === "owner-remote"}
                        value={e.assumptions.runsPerMonth}
                        onChange={(ev) =>
                          save((x) => ({
                            ...x,
                            assumptions: { ...x.assumptions, runsPerMonth: ev.target.value },
                          }))
                        }
                      />
                    </label>
                    <label className="block">
                      <span className="label-mono text-muted-foreground">
                        Cost per hour of the people doing it
                      </span>
                      <input
                        className="field-line mt-1 w-44"
                        inputMode="decimal"
                        value={e.assumptions.hourlyCost}
                        onChange={(ev) =>
                          save((x) => ({
                            ...x,
                            assumptions: { ...x.assumptions, hourlyCost: ev.target.value },
                          }))
                        }
                      />
                    </label>
                    <label className="block">
                      <span className="label-mono text-muted-foreground">Currency label</span>
                      <input
                        className="field-line mt-1 w-24"
                        maxLength={6}
                        value={e.assumptions.currency}
                        onChange={(ev) =>
                          save((x) => ({
                            ...x,
                            assumptions: { ...x.assumptions, currency: ev.target.value },
                          }))
                        }
                      />
                    </label>
                  </div>
                  <ul className="mt-4 divide-y divide-rule border-t border-rule font-mono text-xs">
                    {stats.slice(1).map((s) => {
                      const est = estimateSaving(base?.medianSeconds, s.medianSeconds, runs, cost);
                      return (
                        <li key={s.variant} className="flex flex-wrap gap-x-6 py-2">
                          <span className="w-6 font-semibold">{s.variant}</span>
                          {est ? (
                            <span>
                              ESTIMATE: {est.hours >= 0 ? "saves" : "costs"}{" "}
                              {Math.abs(est.hours).toFixed(1)} hours per month
                              {est.money != null
                                ? `, about ${Math.abs(est.money).toFixed(2)} ${e.assumptions.currency}`.trimEnd()
                                : ""}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              Needs completed trials for Baseline and {s.variant}, and the monthly
                              run count.
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-3 font-mono text-[11px] text-muted-foreground">
                    Formula: (baseline median minus version median) x runs per month x hourly cost.
                    An estimate built on your inputs and the trials above, not a measured saving.
                  </p>
                </div>

                <details className="mt-6 border border-rule bg-card">
                  <summary className="cursor-pointer px-4 py-2 font-mono text-xs">
                    Trial log
                  </summary>
                  <ul className="divide-y divide-rule border-t border-rule font-mono text-xs">
                    {allTrials.map((row) => (
                      <li
                        key={row.trial.id}
                        className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-2"
                      >
                        <span className="w-16 font-semibold">{row.trial.variant}</span>
                        <span>
                          {row.trial.seconds} s ({row.trial.timing})
                        </span>
                        <span>{row.trial.completed ? "completed" : "not completed"}</span>
                        {row.trial.total > 0 && (
                          <span>
                            {row.trial.correct}/{row.trial.total} correct
                          </span>
                        )}
                        <span className="text-muted-foreground">
                          {row.trial.tester} · {fmtDate(row.trial.at)}
                        </span>
                        {row.trial.note && (
                          <span className="w-full text-muted-foreground">{row.trial.note}</span>
                        )}
                        {(row.mine || mode !== "member") && (row.entryId || mode === "owner") && (
                          <button
                            type="button"
                            className="ml-auto text-signal underline"
                            onClick={() => void removeRow(row, row.trial.id, "trials")}
                          >
                            delete
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            )}
          </section>

          <section aria-label="Review">
            <Label>05 Review a version</Label>
            <form
              onSubmit={(ev) => void recordReview(ev)}
              className="mt-3 space-y-3 border border-ink bg-card p-4"
            >
              <div className="flex flex-wrap gap-4">
                <Segmented
                  label="Version to review"
                  value={rVariant}
                  options={variantOptions}
                  onChange={setRVariant}
                />
                <Segmented
                  label="Decision"
                  value={decision}
                  options={DECISIONS}
                  onChange={setDecision}
                />
              </div>
              <div className="flex flex-wrap gap-3">
                <input
                  className="field-line max-w-56"
                  placeholder="reviewer name"
                  aria-label="Reviewer name"
                  maxLength={80}
                  value={reviewer}
                  onChange={(ev) => setReviewer(ev.target.value)}
                />
                <input
                  className="field-line min-w-0 flex-1"
                  placeholder="reason (optional)"
                  aria-label="Reason"
                  maxLength={600}
                  value={rNote}
                  onChange={(ev) => setRNote(ev.target.value)}
                />
              </div>
              <button
                className="btn-ink"
                disabled={observer}
                title={observer ? "Observers cannot record results" : undefined}
              >
                Record review
              </button>
            </form>
            {allReviews.length > 0 && (
              <ul className="mt-3 divide-y divide-rule border border-rule bg-card font-mono text-xs">
                {allReviews.map((row) => (
                  <li
                    key={row.review.id}
                    className="flex flex-wrap items-baseline gap-x-4 px-4 py-2"
                  >
                    <span className="w-16 font-semibold">{row.review.variant}</span>
                    <span
                      className={
                        row.review.decision === "approved" ? "text-sage-deep" : "text-signal"
                      }
                    >
                      {row.review.decision}
                    </span>
                    <span className="text-muted-foreground">
                      {row.review.reviewer} · {fmtDate(row.review.at)}
                    </span>
                    {row.review.note && <span className="w-full">{row.review.note}</span>}
                    {(row.mine || mode !== "member") && (row.entryId || mode === "owner") && (
                      <button
                        type="button"
                        className="ml-auto text-signal underline"
                        onClick={() => void removeRow(row, row.review.id, "reviews")}
                      >
                        delete
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
