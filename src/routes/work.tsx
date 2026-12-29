import { shortAddress } from "@/lib/lab/account/siws";
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Label, Mark, Arrow } from "@/components/lab/Wordmark";
import { toast } from "sonner";
import { stopFollowing } from "@/lib/lab/account/flows";
import {
  getSyncError,
  signOutAccount,
  syncNow,
  unshareProject,
  useSync,
  useUser,
} from "@/lib/lab/cloud";
import { releaseHtml } from "@/lib/lab/evolve";
import { download, slug } from "@/lib/lab/csv";
import { startRun, useRun } from "@/lib/lab/engine";
import { pickFile, projectExport, readImport, saveImported } from "@/lib/lab/files";
import {
  adoptGuestWork,
  clearLocalData,
  createProject,
  guestWork,
  storageUse,
  deleteProject,
  logEvent,
  sortedExperiments,
  sortedProjects,
  updateProject,
  useHydrated,
  useLab,
} from "@/lib/lab/store";
import { budgetOf, VARIANT_LETTERS, type Project } from "@/lib/lab/types";
import { fmtDate, fmtMs } from "@/lib/lab/url";

export const Route = createFileRoute("/work")({
  head: () => ({
    meta: [
      { title: "My work · ???" },
      {
        name: "description",
        content: "Your saved agents: reopen, run again, pause, export, share or delete them.",
      },
      { property: "og:title", content: "My work · ???" },
      {
        property: "og:description",
        content: "Your saved agents, their versions, winners and activity.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Work,
});

function AgentRow({ p, from }: { p: Project; from?: string | undefined }) {
  const navigate = useNavigate();
  const { run } = useRun(p.id);
  const { user } = useUser();
  const [confirm, setConfirm] = useState(false);
  const winnerRev = p.winner ? p.revisions.findIndex((r) => r.id === p.winner?.revisionId) : -1;
  const budget = budgetOf(p);
  if (p.release) {
    const r = p.release;
    return (
      <li
        className="grid gap-4 border-b border-ink py-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start"
        data-testid="release-row"
      >
        <div className="min-w-0">
          <p className="label-mono text-signal">Release v{r.version}</p>
          <Link
            to="/lab/$id"
            params={{ id: p.id }}
            className="display-type mt-1 block truncate text-3xl hover:text-signal sm:text-4xl"
          >
            {p.revisions[0]?.specs[0]?.title ?? p.name}
          </Link>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs text-muted-foreground">
            <div>
              <dt className="inline">From </dt>
              <dd className="inline text-ink">{from ?? "an agent no longer here"}</dd>
            </div>
            <div>
              <dt className="inline">Author </dt>
              <dd className="inline text-ink">{r.author}</dd>
            </div>
            <div>
              <dt className="inline">Data </dt>
              <dd className="inline text-ink">{r.includesData ? "included by choice" : "blank"}</dd>
            </div>
            <div>
              <dt className="inline">Link </dt>
              <dd className={`inline ${p.shareToken ? "text-signal" : "text-ink"}`}>
                {p.shareToken ? "active" : "none"}
              </dd>
            </div>
            <div>
              <dt className="inline">Released </dt>
              <dd className="inline text-ink">{fmtDate(r.at)}</dd>
            </div>
          </dl>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/lab/$id" params={{ id: p.id }} className="btn-ink">
            Open release
          </Link>
          <button
            type="button"
            className="btn-line"
            onClick={() =>
              download(
                `${slug(p.revisions[0]?.specs[0]?.title ?? p.name)}-v${r.version}.html`,
                releaseHtml(p),
                "text/html",
              )
            }
          >
            Download
          </button>
          {p.shareToken && (
            <button
              type="button"
              className="btn-line"
              onClick={() =>
                void unshareProject(p.id).then(
                  () => toast("Release link revoked. Earlier downloads are not retracted."),
                  (e: unknown) =>
                    toast.error(e instanceof Error ? e.message : "The link could not be revoked."),
                )
              }
            >
              Revoke link
            </button>
          )}
          {confirm ? (
            <>
              <button
                type="button"
                className="btn-ink !border-signal !bg-signal"
                onClick={() => deleteProject(p.id)}
              >
                Confirm
              </button>
              <button type="button" className="btn-line" onClick={() => setConfirm(false)}>
                Keep
              </button>
            </>
          ) : (
            <button type="button" className="btn-line" onClick={() => setConfirm(true)}>
              Delete
            </button>
          )}
        </div>
      </li>
    );
  }
  return (
    <li className="grid gap-4 border-b border-ink py-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
      <div className="min-w-0">
        <Link
          to="/lab/$id"
          params={{ id: p.id }}
          className="display-type block truncate text-3xl hover:text-signal sm:text-4xl"
        >
          {p.name || "Untitled agent"}
        </Link>
        {user && (
          <p className="mt-2 break-all font-mono text-xs text-muted-foreground">
            Agent {p.id} · Wallet {shortAddress(user.address)}
          </p>
        )}
        {p.task && (
          <p className="mt-2 line-clamp-2 max-w-[70ch] text-[15px] text-ink/80">{p.task}</p>
        )}
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs text-muted-foreground">
          <div>
            <dt className="inline">Version </dt>
            <dd className="inline text-ink">
              {p.revisions.length ? `v${p.revisions.length}` : "not run"}
            </dd>
          </div>
          <div>
            <dt className="inline">Winner </dt>
            <dd className="inline text-ink">
              {p.winner && winnerRev >= 0
                ? `${VARIANT_LETTERS[p.winner.variant]} in v${winnerRev + 1}`
                : "none"}
            </dd>
          </div>
          <div>
            <dt className="inline">Source </dt>
            <dd className="inline text-ink">
              {[
                p.source
                  ? p.source.kind === "url"
                    ? new URL(p.source.finalUrl ?? p.source.url ?? "https://x").hostname
                    : p.source.kind
                  : p.pendingUrl
                    ? "url pending"
                    : "",
                p.dataset ? `${p.dataset.rows.length} rows` : "",
              ]
                .filter(Boolean)
                .join(" + ") || "none"}
            </dd>
          </div>
          <div>
            <dt className="inline">Requests </dt>
            <dd className={`inline ${budget.left ? "text-ink" : "text-signal"}`}>
              {budget.used} of {budget.cap}
            </dd>
          </div>
          <div>
            <dt className="inline">Memory </dt>
            <dd className="inline text-ink">{p.memory.length}</dd>
          </div>
          <div>
            <dt className="inline">Status </dt>
            <dd className={`inline ${p.paused ? "text-signal" : "text-ink"}`}>
              {run ? "running" : p.paused ? "paused" : "ready"}
            </dd>
          </div>
          <div>
            <dt className="inline">Updated </dt>
            <dd className="inline text-ink">{fmtDate(p.updatedAt)}</dd>
          </div>
        </dl>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-ink"
          disabled={Boolean(run) || p.paused || budget.left <= 0}
          title={
            budget.left <= 0
              ? "This agent reached its request cap. Open it to raise the cap."
              : undefined
          }
          onClick={() => {
            void startRun(p.id, { kind: p.revisions.length ? "retry" : "generate" });
            void navigate({ to: "/lab/$id", params: { id: p.id } });
          }}
        >
          Run again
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
          onClick={() => download(`${slug(p.name)}.qqq.json`, projectExport(p), "application/json")}
        >
          Export
        </button>
        {confirm ? (
          <>
            <button
              type="button"
              className="btn-ink !border-signal !bg-signal"
              onClick={() => deleteProject(p.id)}
            >
              Confirm
            </button>
            <button type="button" className="btn-line" onClick={() => setConfirm(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className="btn-line" onClick={() => setConfirm(true)}>
            Delete
          </button>
        )}
      </div>
    </li>
  );
}

function Work() {
  const hydrated = useHydrated();
  const lab = useLab();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, ready } = useUser();
  const sync = useSync();
  const [error, setError] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const projects = sortedProjects(lab);
  const experiments = sortedExperiments(lab);
  const activity = projects
    .flatMap((p) => p.events.map((e) => ({ ...e, project: p })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 25);

  const importFile = async () => {
    setError("");
    const f = await pickFile();
    if (!f) return;
    try {
      const got = await readImport(f);
      if (got.kind === "project") {
        saveImported(got);
        void navigate({ to: "/lab/$id", params: { id: got.project.id } });
      } else if (got.kind === "experiment") {
        saveImported(got);
        void navigate({ to: "/enterprise/$id", params: { id: got.experiment.id } });
      } else {
        const p = createProject(
          got.kind === "dataset"
            ? { task: "", dataset: got.dataset, name: f.name }
            : { task: "", source: got.evidence, name: f.name },
        );
        void navigate({ to: "/lab/$id", params: { id: p.id } });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    }
  };

  const [unsynced, setUnsynced] = useState(false);
  /** Syncs first. If that fails, the person decides whether to lose the unsynced changes. */
  const signOut = async (force = false) => {
    if (!force) {
      await syncNow();
      if (getSyncError()) return setUnsynced(true);
    }
    setUnsynced(false);
    await queryClient.cancelQueries();
    queryClient.clear();
    stopFollowing();
    await signOutAccount().catch(() =>
      setError("Sign out did not finish. Check your connection and try again."),
    );
  };
  const guest = hydrated && user ? guestWork() : { projects: 0, experiments: 0 };
  const used = hydrated ? storageUse() : 0;

  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-24 pt-10 sm:px-8">
      <div className="flex items-center gap-3">
        <Mark />
        <Label>Saved agents</Label>
      </div>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
        <h1 className="display-type text-[18vw] sm:text-[12vw] lg:text-[9rem]">My work</h1>
        <div className="flex flex-wrap gap-2 pb-3">
          <Link to="/" className="btn-ink">
            New run <Arrow />
          </Link>
          <button type="button" className="btn-line" onClick={() => void importFile()}>
            Import file
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 font-mono text-xs text-signal">
          ! {error}
        </p>
      )}

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {!hydrated ? null : projects.length === 0 ? (
            <div className="border border-dashed border-ink p-8 sm:p-12">
              <h2 className="display-type text-4xl sm:text-5xl">No agents yet.</h2>
              <p className="mt-4 max-w-[52ch] text-muted-foreground">
                An agent is one task with its source, its three interfaces, every revision and the
                winner you picked. Start one from the lab, or import a CSV, JSON or exported agent
                file.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <Link to="/" className="btn-ink">
                  Ask your first question <Arrow />
                </Link>
                <button type="button" className="btn-line" onClick={() => void importFile()}>
                  Import file
                </button>
              </div>
            </div>
          ) : (
            <ul className="border-t border-ink">
              {projects.map((p) => (
                <AgentRow
                  key={p.id}
                  p={p}
                  from={p.release ? lab.projects[p.release.of]?.name : undefined}
                />
              ))}
            </ul>
          )}

          {experiments.length > 0 && (
            <section className="mt-14">
              <Label>Enterprise experiments in this browser</Label>
              <ul className="mt-3 border-t border-ink">
                {experiments.map((e) => (
                  <li
                    key={e.id}
                    className="flex flex-wrap items-baseline justify-between gap-3 border-b border-rule py-3"
                  >
                    <Link
                      to="/enterprise/$id"
                      params={{ id: e.id }}
                      className="text-xl font-semibold tracking-tight hover:text-signal"
                    >
                      {e.name || "Untitled experiment"}
                    </Link>
                    <span className="font-mono text-xs text-muted-foreground">
                      {e.trials.length} trials · updated {fmtDate(e.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <section className="border border-ink bg-card">
            <header className="border-b border-ink px-4 py-2.5">
              <Label>Storage</Label>
            </header>
            <div className="space-y-3 p-4 text-sm">
              {!ready ? null : user ? (
                <>
                  <p>
                    Signed in with wallet{" "}
                    <Link
                      to="/auth"
                      className="break-all font-mono text-xs underline underline-offset-2"
                    >
                      {user.address}
                    </Link>
                    . Agents sync to your private storage. Only you can read them unless you create
                    a share link.
                  </p>
                  <p className="font-mono text-xs text-muted-foreground" role="status">
                    {sync.busy
                      ? "Syncing now"
                      : sync.error
                        ? sync.error
                        : sync.at
                          ? `Last synced ${fmtDate(sync.at)}`
                          : "Not synced yet"}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-line"
                      disabled={sync.busy}
                      onClick={() => void syncNow()}
                    >
                      Sync now
                    </button>
                    <button type="button" className="btn-line" onClick={() => void signOut()}>
                      Sign out
                    </button>
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    Signing out removes your account's work from this browser. It stays in your
                    private storage.
                  </p>
                  {unsynced && (
                    <div role="alert" className="border border-signal p-3">
                      <p>
                        The last changes could not be synced. Signing out now removes them from this
                        browser for good.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn-ink !border-signal !bg-signal"
                          onClick={() => void signOut(true)}
                        >
                          Sign out and discard them
                        </button>
                        <button
                          type="button"
                          className="btn-line"
                          onClick={() => setUnsynced(false)}
                        >
                          Stay signed in
                        </button>
                      </div>
                    </div>
                  )}
                  {guest.projects + guest.experiments > 0 && (
                    <div className="border border-ink p-3">
                      <p>
                        This browser also holds guest work made before you signed in:{" "}
                        {guest.projects} {guest.projects === 1 ? "agent" : "agents"} and{" "}
                        {guest.experiments} {guest.experiments === 1 ? "experiment" : "experiments"}
                        . It has not been uploaded and is hidden while you are signed in.
                      </p>
                      <button
                        type="button"
                        className="btn-line mt-2"
                        onClick={() => {
                          const n = adoptGuestWork();
                          setError("");
                          toast(`${n} ${n === 1 ? "item" : "items"} moved into your account.`);
                        }}
                      >
                        Move it into my account
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>
                    Guest mode. Everything is saved in this browser only. Connect a Solana wallet to
                    sync privately across devices and to create share links.
                  </p>
                  <Link to="/auth" className="btn-ink">
                    Connect wallet
                  </Link>
                </>
              )}
              <div className="border-t border-rule pt-3">
                {confirmClear ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-ink !border-signal !bg-signal"
                      onClick={() => {
                        clearLocalData();
                        setConfirmClear(false);
                      }}
                    >
                      Erase this browser's copy
                    </button>
                    <button
                      type="button"
                      className="btn-line"
                      onClick={() => setConfirmClear(false)}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="label-mono text-signal underline underline-offset-4"
                    onClick={() => setConfirmClear(true)}
                  >
                    Clear this browser
                  </button>
                )}
                <p
                  className="mb-2 font-mono text-[11px] text-muted-foreground"
                  data-testid="storage-use"
                >
                  This browser holds {(used / 1e6).toFixed(2)} of about 5 million characters it
                  allows.
                </p>
                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                  Removes the local copy{user ? " and, at the next sync, your synced copies" : ""}.
                  Export first if you want a backup.
                </p>
              </div>
            </div>
          </section>

          <section className="border border-ink bg-card">
            <header className="border-b border-ink px-4 py-2.5">
              <Label>Activity</Label>
            </header>
            {activity.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">
                Nothing has happened yet. Activity appears here as you run, compare and export.
              </p>
            ) : (
              <ol className="divide-y divide-rule">
                {activity.map((a, i) => (
                  <li key={i} className="px-4 py-2 font-mono text-xs">
                    <span className={a.error ? "text-signal" : ""}>{a.label}</span>
                    {a.ms != null && (
                      <span className="text-muted-foreground"> · {fmtMs(a.ms)}</span>
                    )}
                    <span className="block truncate text-[10px] text-muted-foreground">
                      {a.project.name} · {fmtDate(a.at)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
