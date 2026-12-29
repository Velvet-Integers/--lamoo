import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ReportVerifier } from "@/components/lab/SignedReport";
import { IncomingInvites } from "@/components/lab/TeamWallets";
import { Arrow, Label, Mark } from "@/components/lab/Wordmark";
import { fetchJoined, useUser } from "@/lib/lab/cloud";
import { pickFile, readImport, saveImported } from "@/lib/lab/files";
import { putExperiment, sortedExperiments, useHydrated, useLab } from "@/lib/lab/store";
import { uid, type Experiment } from "@/lib/lab/types";
import { fmtDate } from "@/lib/lab/url";

export const Route = createFileRoute("/enterprise/")({
  head: () => ({
    meta: [
      { title: "Enterprise challenger lab · ???" },
      {
        name: "description",
        content:
          "Challenge an existing process with a private experiment. Run baseline against alternatives, record real trials and review the result as a team.",
      },
      { property: "og:title", content: "Enterprise challenger lab · ???" },
      {
        property: "og:description",
        content: "Challenge an existing process with a private experiment and real trial results.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Enterprise,
});

const STEPS = [
  [
    "01",
    "Describe the process",
    "Name it, write the steps your team follows today and attach the structured data it works on.",
  ],
  [
    "02",
    "Generate challengers",
    "Three alternative interfaces are built on your data. Your current process is the baseline.",
  ],
  [
    "03",
    "Run trials",
    "Time real attempts at baseline and at each challenger. Record completion and accuracy.",
  ],
  [
    "04",
    "Review and export",
    "Compare the results, approve or reject versions and export everything.",
  ],
] as const;

function Enterprise() {
  const hydrated = useHydrated();
  const lab = useLab();
  const navigate = useNavigate();
  const { user } = useUser();
  const [name, setName] = useState("");
  const [process, setProcess] = useState("");
  const [error, setError] = useState("");
  const experiments = sortedExperiments(lab);
  const joined = useQuery({
    queryKey: ["joined", user?.id],
    queryFn: fetchJoined,
    enabled: Boolean(user),
  });

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Give the experiment a name.");
    const now = new Date().toISOString();
    const exp: Experiment = {
      id: uid(),
      name: name.trim(),
      process: process.trim(),
      baselineSteps: "",
      createdAt: now,
      updatedAt: now,
      states: {},
      trials: [],
      reviews: [],
      assumptions: { runsPerMonth: "", hourlyCost: "", currency: "" },
    };
    putExperiment(exp, false);
    void navigate({ to: "/enterprise/$id", params: { id: exp.id } });
  };

  const importFile = async () => {
    setError("");
    const f = await pickFile(".json");
    if (!f) return;
    try {
      const got = await readImport(f);
      if (got.kind !== "experiment") return setError("That file is not an exported experiment.");
      saveImported(got);
      void navigate({ to: "/enterprise/$id", params: { id: got.experiment.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed.");
    }
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-24 pt-10 sm:px-8">
      <div className="flex items-center gap-3">
        <Mark />
        <Label>Challenger lab</Label>
        <Label className="ml-auto text-muted-foreground">private by default</Label>
      </div>
      <h1 className="display-type mt-6 text-[15vw] sm:text-[11vw] lg:text-[8.5rem]">
        Challenge
        <br />
        your own flow.
      </h1>
      <p className="mt-6 max-w-[56ch] text-lg text-ink/80">
        Bring a process your team already runs. Test it against three alternatives with real
        attempts by real people, then decide with numbers you recorded yourselves.
      </p>

      <ol className="mt-12 grid border-t border-ink sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([n, t, d]) => (
          <li
            key={n}
            className="border-b border-rule py-5 pr-6 sm:border-b-0 lg:border-r lg:pl-6 lg:first:pl-0 lg:last:border-r-0"
          >
            <span className="label-mono text-signal">{n}</span>
            <h2 className="mt-2 text-xl font-semibold tracking-tight">{t}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{d}</p>
          </li>
        ))}
      </ol>

      <div className="mt-14 grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <form onSubmit={create} className="border border-ink bg-card">
          <header className="border-b border-ink px-4 py-2.5">
            <Label>New experiment</Label>
          </header>
          <div className="space-y-4 p-4">
            <label className="block">
              <Label>Process name</Label>
              <input
                className="field-line mt-1"
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                placeholder="the process you want to challenge"
              />
            </label>
            <label className="block">
              <Label>What it is for</Label>
              <textarea
                className="field-line mt-1"
                rows={3}
                maxLength={2000}
                value={process}
                onChange={(e) => setProcess(e.target.value)}
                placeholder="what the people doing it are trying to get done"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button className="btn-ink">
                Create experiment <Arrow />
              </button>
              <button type="button" className="btn-line" onClick={() => void importFile()}>
                Import experiment
              </button>
            </div>
            {error && (
              <p role="alert" className="font-mono text-xs text-signal">
                ! {error}
              </p>
            )}
            <p className="font-mono text-[11px] text-muted-foreground">
              Experiments start in this browser only. Team access is opt in: sign in with a wallet,
              then invite a wallet address or create an invite link inside the experiment, and
              revoke either whenever you like.
            </p>
          </div>
        </form>

        <div>
          <IncomingInvites />
          <Label>Your experiments</Label>
          {!hydrated ? null : experiments.length === 0 ? (
            <p className="mt-3 border border-dashed border-ink p-6 text-muted-foreground">
              None yet. Name a process on the left to start your first private experiment.
            </p>
          ) : (
            <ul className="mt-3 border-t border-ink">
              {experiments.map((e) => (
                <li key={e.id} className="border-b border-rule py-4">
                  <Link
                    to="/enterprise/$id"
                    params={{ id: e.id }}
                    className="display-type block truncate text-3xl hover:text-signal"
                  >
                    {e.name}
                  </Link>
                  <span className="mt-1 block font-mono text-xs text-muted-foreground">
                    {e.alternatives ? "3 challengers" : "no challengers yet"} · {e.trials.length}{" "}
                    trials · {e.inviteToken ? "team invite active" : "private"} ·{" "}
                    {fmtDate(e.updatedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {joined.error && (
            <p role="alert" className="mt-6 font-mono text-xs text-signal">
              ! {joined.error.message}
            </p>
          )}
          {user && (joined.data?.length ?? 0) > 0 && (
            <>
              <Label className="mt-10 block">Shared with you</Label>
              <ul className="mt-3 border-t border-ink">
                {joined.data?.map((e) => (
                  <li key={e.id} className="border-b border-rule py-4">
                    <Link
                      to="/enterprise/$id"
                      params={{ id: e.id }}
                      className="display-type block truncate text-3xl hover:text-signal"
                    >
                      {e.name}
                    </Link>
                    <span className="mt-1 block font-mono text-xs text-muted-foreground">
                      {e.role} · {fmtDate(e.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <section
        aria-label="Verify a signed report"
        className="mt-14 max-w-xl border border-ink bg-card"
      >
        <header className="border-b border-ink px-4 py-2.5">
          <Label>Signed reports</Label>
        </header>
        <div className="p-4 text-sm">
          <ReportVerifier />
        </div>
      </section>
    </main>
  );
}
