import { useState, useEffect, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { FRAMES } from "@/lib/lab/gallery";
import { useUser } from "@/lib/lab/cloud";
import { api, type Access } from "@/lib/lab/connect/client";
import { inspectAll, type Inspection } from "@/lib/lab/connect/probe";
import { startRun } from "@/lib/lab/engine";
import { getScope, sortedProjects, createProject, useLab } from "@/lib/lab/store";
import {
  tally,
  VARIANT_LETTERS,
  budgetOf,
  truncationNote,
  type Dataset,
  type Project,
} from "@/lib/lab/types";
import { bindRows } from "@/lib/lab/normalize";
import { repo } from "@/lib/lab/native";
import { download } from "@/lib/lab/csv";
import "./connections.css";

const sections = ["Import", "Compare", "Inspect", "Observe", "Replay", "Review", "API"] as const;
const guide = repo + "/blob/main/docs/connections.md";
type Props = {
  access: Access | undefined;
  project: Project | undefined;
  select: (s: string) => void;
};
function useAction() {
  const [pending, set] = useState(""),
    [error, warn] = useState("");
  async function run(title: string, work: () => Promise<void>) {
    if (pending) return;
    set(title);
    warn("");
    try {
      await work();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Request failed.");
    } finally {
      set("");
    }
  }
  return {
    run,
    busy: !!pending,
    feedback: (
      <div role="status" aria-live="polite">
        {pending && <p className="animate-pulse">{pending}…</p>}
        {error && <p className="border-l-2 border-signal pl-3">{error}</p>}
      </div>
    ),
  };
}
function Field({
  name,
  value,
  change,
  hint = "",
}: {
  name: string;
  value: string;
  change: (s: string) => void;
  hint?: string;
}) {
  return (
    <label>
      {name}
      <input
        type="text"
        value={value}
        placeholder={hint}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
function Panel({ name, detail, children }: { name: string; detail: string; children: ReactNode }) {
  return (
    <section className="jack-panel">
      <h2 className="display-type text-4xl">{name}</h2>
      <p className="max-w-2xl text-muted-foreground">{detail}</p>
      {children}
    </section>
  );
}
function Flag({ name, ready }: { name: string; ready: boolean | undefined }) {
  return (
    <span className="inline-flex items-center gap-2 font-mono text-xs">
      <span
        aria-hidden
        className={"size-2 " + (ready ? "bg-[#92be86]" : "bg-current opacity-40")}
      />
      {name} · {ready === undefined ? "unknown" : ready ? "configured" : "setup needed"}
    </span>
  );
}
function Open({ id }: { id: string }) {
  return (
    <Link className="btn-line" to="/lab/$id" params={{ id }}>
      Open workbench ↗
    </Link>
  );
}
function Gate({ access }: { access: Access | undefined }) {
  if (access?.operator) return null;
  return (
    <p className="text-xs">
      Shared services require the operator wallet of this deployment.{" "}
      <Link className="underline" to="/auth">
        Sign in
      </Link>{" "}
      ·{" "}
      <a href={guide} className="underline">
        Setup guide
      </a>
    </p>
  );
}

type Account = { id: string; service: string };
function ImportPanel({ access, select }: Props) {
  const { user } = useUser();
  const [service, choose] = useState("public"),
    [book, setBook] = useState(""),
    [sheet, setSheet] = useState(""),
    [range, setRange] = useState(""),
    [drive, setDrive] = useState("");
  const [connection, pick] = useState(""),
    [accounts, list] = useState<Account[]>([]),
    [auth, show] = useState("");
  const [preview, previewed] = useState<Dataset>(),
    [task, describe] = useState(""),
    [created, save] = useState("");
  const { run, busy, feedback } = useAction();
  const privateRead = service !== "public",
    nango = access?.configured.nango;
  const source = {
    service,
    connection,
    book: book.trim(),
    sheet: sheet.trim(),
    range: range.trim().toUpperCase(),
    ...(service === "excel" && drive ? { drive: drive.trim() } : {}),
  };
  function reset() {
    previewed(undefined);
    save("");
  }
  return (
    <Panel
      name="Bring your own rows"
      detail="Read a sheet into a new project. Preview the column names and first three rows before saving. The first row must contain headers."
    >
      <Flag name="Nango OAuth" ready={nango} />
      <fieldset disabled={busy} className="space-y-4">
        <label>
          Data source
          <select
            value={service}
            onChange={(e) => {
              choose(e.target.value);
              pick("");
              show("");
              setBook("");
              reset();
            }}
          >
            <option value="public">Google Sheets · public link</option>
            <option value="sheets">Google Sheets · connected account</option>
            <option value="excel">Excel · OneDrive or SharePoint</option>
          </select>
        </label>
        {privateRead && (
          <>
            <p className="text-sm">
              Only connections for the current account are available. After authorising, return here
              and refresh the list.
            </p>
            {!user && (
              <Link to="/auth" className="underline">
                Sign in to connect
              </Link>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-line"
                disabled={!user || !nango}
                onClick={() =>
                  run("Requesting access", async () => {
                    show("");
                    show((await api<{ url: string }>("connect", { service })).url);
                  })
                }
              >
                Get authorisation link
              </button>
              {auth && (
                <a target="_blank" rel="noreferrer" className="btn-ink" href={auth}>
                  Authorise ↗
                </a>
              )}
              <button
                className="btn-line"
                disabled={!user || !nango}
                onClick={() =>
                  run("Refreshing accounts", async () => {
                    pick("");
                    reset();
                    list(await api<Account[]>("connections", {}));
                    show("");
                  })
                }
              >
                Refresh connections
              </button>
            </div>
            <label>
              Connected account
              <select
                value={connection}
                onChange={(e) => {
                  pick(e.target.value);
                  reset();
                }}
              >
                <option value="">Select a connection</option>
                {accounts
                  .filter((c) => c.service === service)
                  .map((c) => (
                    <option key={c.id}>{c.id}</option>
                  ))}
              </select>
            </label>
          </>
        )}
        <Field
          name={service === "excel" ? "Workbook item ID" : "Spreadsheet link or ID"}
          change={(s) => {
            reset();
            setBook(s.match(/spreadsheets\/d\/([\w-]+)/)?.[1] ?? s);
          }}
          value={book}
        />
        {service === "excel" && (
          <Field
            name="SharePoint drive ID (optional)"
            change={(s) => {
              setDrive(s);
              reset();
            }}
            value={drive}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            name="Worksheet name"
            value={sheet}
            change={(s) => {
              setSheet(s);
              reset();
            }}
          />
          <Field
            name="Cell range"
            hint="A1:D20"
            value={range}
            change={(s) => {
              setRange(s);
              reset();
            }}
          />
        </div>
        <button
          className="btn-ink"
          disabled={!book || !sheet || !range || (privateRead && !connection)}
          onClick={() =>
            run("Reading spreadsheet", async () => {
              reset();
              previewed(await api<Dataset>(privateRead ? "sheet" : "public-sheet", source));
            })
          }
        >
          Preview range
        </button>
        {preview && (
          <>
            <div className="overflow-auto border border-rule">
              <table className="w-full text-left font-mono text-xs">
                <thead>
                  <tr>
                    {(preview.labels ?? preview.columns).map((s, i) => (
                      <th className="whitespace-nowrap bg-ink px-3 py-2 text-background" key={i}>
                        {s}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 3).map((r, i) => (
                    <tr key={i}>
                      {r.map((c, j) => (
                        <td className="max-w-60 truncate border-t border-rule p-3" key={j}>
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              {preview.rows.length} rows · {preview.columns.length} columns ·{" "}
              {user ? "Saved projects sync to your account." : "Saved in this browser."}{" "}
              {truncationNote(preview)}
            </p>
            <Field name="What do you want to do with these rows?" value={task} change={describe} />
            {created ? (
              <Open id={created} />
            ) : (
              <button
                className="btn-ink"
                disabled={!task.trim() || task.length > 2000}
                onClick={() =>
                  run("Building three local variants", async () => {
                    const p = createProject({ task, dataset: preview });
                    select(p.id);
                    save(p.id);
                    if (!(await startRun(p.id, { kind: "local" })))
                      throw new Error("Import saved. Open the workbench to retry.");
                  })
                }
              >
                Create three local variants
              </button>
            )}
          </>
        )}
      </fieldset>
      {feedback}
    </Panel>
  );
}
function Compare({ project: p, access }: Props) {
  const { run, busy, feedback } = useAction();
  const c = access?.configured;
  const left = p ? budgetOf(p).left : 0;
  const [consent, agree] = useState(false),
    [sent, done] = useState(false);
  const ok = !!(
    access?.operator &&
    c?.openai &&
    c.claude &&
    c.gemini &&
    p?.task.trim() &&
    !p.paused &&
    !p.release &&
    left >= 3
  );
  return (
    <Panel
      name="Blind trial"
      detail="Send one brief to three models in parallel. Try their designs in random order, then choose a winner in the workbench to reveal the model names."
    >
      <div className="flex flex-wrap gap-4">
        <Flag name="OpenAI" ready={c?.openai} />
        <Flag name="Claude" ready={c?.claude} />
        <Flag name="Gemini" ready={c?.gemini} />
      </div>
      <Gate access={access} />
      {p && (
        <>
          <blockquote className="border-l-2 border-signal pl-4">
            {p.task || "Add a task in the workbench."}
          </blockquote>
          <p className="font-mono text-xs">
            {left} requests left · 3 required ·{" "}
            {p.paused ? "paused" : p.release ? "read-only release" : "working project"}
          </p>
          {p.dataset && (
            <p className="text-xs">
              Columns · {p.dataset.columns.join(", ")} · {p.dataset.totalRows} rows
            </p>
          )}
          <label className="!flex items-start gap-3">
            <input type="checkbox" checked={consent} onChange={(e) => agree(e.target.checked)} />
            Send this brief, column keys and row count to all three providers. Charges may apply.
            Cells, captures and memory stay out of the request.
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-ink"
              disabled={!ok || !consent || busy}
              onClick={() =>
                run("Waiting for all three designs", async () => {
                  agree(false);
                  done(false);
                  if (!(await startRun(p.id, { kind: "generate", blind: true })))
                    throw new Error("Trial stopped. Open the workbench to see why.");
                  done(true);
                })
              }
            >
              Run blind trial
            </button>
            <Open id={p.id} />
          </div>
          {sent && <p>Three validated entries are ready to compare.</p>}
        </>
      )}
      {feedback}
    </Panel>
  );
}
function Inspect({ project: p, access }: Props) {
  const { run, busy, feedback } = useAction();
  const r = p?.revisions.find((x) => x.id === p.currentRevision);
  const [include, allow] = useState(false);
  const [report, set] = useState<{ source: string; rows: Inspection[] }>();
  const ready = access?.configured.browserbase;
  function inspect(cloud: boolean) {
    if (!p || !r) return;
    void run("Testing controls at two widths", async () => {
      set(undefined);
      const specs = r.specs.map((s) => bindRows(s, p.dataset));
      const rows = cloud
        ? await api<Inspection[]>("browser", { specs, confirm: true })
        : await inspectAll(specs);
      set({ source: cloud ? "Browserbase" : "This browser", rows });
      allow(false);
    });
  }
  return (
    <Panel
      name="Test the controls"
      detail="Each design opens in an isolated copy at 375 and 1280 pixels. The runner checks layout, exercises a control and records the built-in tests. Changes are discarded."
    >
      <Flag name="Browserbase" ready={ready} />
      {!r ? (
        <p>Choose a project with a saved design.</p>
      ) : (
        <>
          <div>
            <button className="btn-ink" disabled={busy} onClick={() => inspect(false)}>
              Run in this browser
            </button>
          </div>
          <label className="!flex items-start gap-2">
            <input
              type="checkbox"
              disabled={!ready || !access?.operator}
              checked={include}
              onChange={(e) => allow(e.target.checked)}
            />
            Allow Browserbase to process these designs and their bound rows in a paid session.
          </label>
          <button
            className="btn-line"
            disabled={busy || !ready || !access?.operator || !include}
            onClick={() => inspect(true)}
          >
            Run on Browserbase
          </button>
          {feedback}
          {report && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{report.source}</strong>
                <button
                  className="btn-line"
                  onClick={() =>
                    download(
                      "checks-" + r.id + ".json",
                      JSON.stringify({ revision: r.id, ...report }, null, 2),
                      "application/json",
                    )
                  }
                >
                  Save checks ↓
                </button>
              </div>
              {report.rows.map((row) => {
                const t = tally(row.tests);
                return (
                  <details
                    className="border-t border-rule py-2 font-mono text-xs"
                    key={row.variant + row.width}
                  >
                    <summary className="cursor-pointer leading-6">
                      {row.variant} · {row.width}px · {row.renderMs}ms · {t.passed} passed ·{" "}
                      {t.failed} failed · {t.skipped} skipped
                    </summary>
                    {row.tests.map((s, i) => (
                      <p className="mt-2" key={i}>
                        {s.status?.toUpperCase()} / {s.name} · {s.detail}
                      </p>
                    ))}
                  </details>
                );
              })}
            </>
          )}
        </>
      )}
    </Panel>
  );
}
function Observe({ access, select }: Props) {
  const [start, a] = useState(""),
    [finish, b] = useState(""),
    [days, c] = useState("30");
  const [data, put] = useState<{
    started: number;
    completed: number;
    incomplete: number;
    completion: number | null;
    start: string;
    finish: string;
    days: number;
  }>();
  const { run, busy, feedback } = useAction();
  const ok = access?.configured.posthog;
  return (
    <Panel
      name="Where do people stop?"
      detail="PostHog counts distinct people who started and then finished in the same window. Only aggregate counts return."
    >
      <Flag name="PostHog" ready={ok} />
      <Gate access={access} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="Start event" value={start} change={a} />
        <Field name="Finish event" value={finish} change={b} />
      </div>
      <label>
        Window
        <select value={days} onChange={(e) => c(e.target.value)}>
          {[7, 14, 30, 60, 90].map((n) => (
            <option key={n} value={n}>
              {n} days
            </option>
          ))}
        </select>
      </label>
      <button
        className="btn-ink"
        disabled={!access?.operator || !ok || !start.trim() || !finish.trim() || busy}
        onClick={() =>
          run("Querying PostHog", async () => {
            put(undefined);
            put(await api("analytics", { start, finish, days: Number(days) }));
          })
        }
      >
        Measure completion
      </button>
      {feedback}
      {data && (
        <>
          <p>
            {data.start} → {data.finish} · last {data.days} days
          </p>
          <p className="font-mono">
            {data.started} started · {data.completed} finished · {data.incomplete} incomplete
          </p>
          {data.completion !== null && (
            <>
              <progress className="w-full" value={data.completed} max={data.started} />
              <p>{(data.completion * 100).toFixed(1)}% completion</p>
              <button
                className="btn-line"
                onClick={() =>
                  run("Saving", async () => {
                    const p = createProject({
                      task:
                        "Improve the steps between " +
                        data.start +
                        " and " +
                        data.finish +
                        ". PostHog measured " +
                        data.incomplete +
                        " of " +
                        data.started +
                        " starters without a later finish in the past " +
                        data.days +
                        " days.",
                    });
                    select(p.id);
                    await startRun(p.id, { kind: "local" });
                  })
                }
              >
                Create a local project from these findings
              </button>
            </>
          )}
        </>
      )}
    </Panel>
  );
}
type Tx = { signature: string; slot: number };
function Replay({ access }: Props) {
  const [address, set] = useState(""),
    [txs, show] = useState<Tx[]>();
  const [signature, choose] = useState(""),
    [job, queued] = useState(""),
    [record, display] = useState<{ history: Tx; meta: { checked: string } }>();
  const { run, busy, feedback } = useAction();
  const c = access?.configured;
  const dispatch = (job: "verify" | "replay") => {
    if (
      !window.confirm(
        job === "verify"
          ? "Request a GitHub Actions run of the native reference proofs?"
          : "Send this public signature to GitHub Actions for a historical replay?",
      )
    )
      return;
    void run("Requesting workflow", async () => {
      queued("");
      queued((await api<{ url: string }>(job, { job, signature, confirm: true })).url);
    });
  };
  return (
    <Panel
      name="Inspect mainnet history"
      detail="Find successful, finalised transactions for a public address. A workflow request queues a separate verification run. No wallet or signing access is involved."
    >
      <div className="flex flex-wrap gap-3">
        <Flag name="Helius" ready={c?.helius} />
        <Flag name="Actions dispatch" ready={c?.dispatch} />
      </div>
      <Gate access={access} />
      <Field
        name="Public address or program"
        value={address}
        change={(s) => {
          set(s);
          show(undefined);
        }}
      />
      <button
        className="btn-ink"
        disabled={busy || !c?.helius || !access?.operator || !address.trim()}
        onClick={() =>
          run("Fetching finalised transactions", async () => {
            show(undefined);
            show(
              (await api<{ transactions: Tx[] }>("history", { address: address.trim() }))
                .transactions,
            );
          })
        }
      >
        Read history
      </button>
      {txs?.length === 0 && <p>No matching transactions.</p>}
      {txs?.map((t) => (
        <button
          key={t.signature}
          className="block cursor-pointer text-left font-mono text-xs underline"
          onClick={() => choose(t.signature)}
        >
          Slot {t.slot} · {t.signature.slice(0, 20)}…
        </button>
      ))}
      <Field name="Transaction signature" value={signature} change={choose} />
      <div className="flex flex-wrap gap-2">
        <button
          className="btn-line"
          disabled={!c?.dispatch || !access?.operator || busy || !signature}
          onClick={() => dispatch("replay")}
        >
          Queue replay
        </button>
        <button
          disabled={!c?.dispatch || !access?.operator || busy}
          className="btn-line"
          onClick={() => dispatch("verify")}
        >
          Queue native Lean check
        </button>
        <a href={repo + "/actions/workflows/experiments.yml"} className="btn-line">
          Open Actions ↗
        </a>
      </div>
      {job && (
        <a className="underline" href={job}>
          Queued · check workflow outcome ↗
        </a>
      )}
      <hr />
      <div className="flex flex-wrap gap-2">
        <button
          className="btn-ink"
          disabled={busy}
          onClick={() =>
            run("Reading published evidence", async () => display(await api("results")))
          }
        >
          Read published capture
        </button>
        <Link to="/sol2lean" className="btn-line">
          Open Solana lab ↗
        </Link>
      </div>
      {record && (
        <p className="break-all font-mono text-xs">
          Recorded · {record.meta.checked} · slot {record.history.slot}
          <br />
          {record.history.signature}
        </p>
      )}
      {feedback}
    </Panel>
  );
}
function Review({ access, project: p }: Props) {
  const { run, busy, feedback } = useAction();
  const w = p?.winner;
  const rev = p?.revisions.find((r) => r.id === w?.revisionId);
  const spec = w && rev?.specs[w.variant];
  const t = tally(w && p?.measures[w.revisionId + ":" + w.variant]?.tests);
  const summary =
    p && spec && w
      ? {
          name: p.name.slice(0, 100),
          revision: w.revisionId,
          winner: VARIANT_LETTERS[w.variant],
          title: spec.title.slice(0, 90),
          passed: t.passed,
          failed: t.failed,
          skipped: t.skipped,
        }
      : null;
  const [result, set] = useState("");
  const [options, list] = useState<Account[]>([]),
    [connection, choose] = useState(""),
    [book, change] = useState(""),
    [sheet, tab] = useState("");
  const { user } = useUser();
  function send(action: "slack" | "n8n") {
    if (
      !summary ||
      !window.confirm(
        "Send only this displayed summary to " +
          (action === "slack"
            ? "the configured Slack channel?"
            : "n8n and trigger its configured workflow?"),
      )
    )
      return;
    void run("Sending summary", async () => {
      set("");
      const res = await api<{ deliveryId?: string; timestamp?: string }>(action, {
        ...summary,
        confirm: true,
      });
      set(
        action === "slack"
          ? "Review sent · " + res.timestamp
          : "Webhook accepted · " + res.deliveryId,
      );
    });
  }
  return (
    <Panel
      name="Send the decision"
      detail="Review the exact fields below. Slack records a team decision on the message. The n8n button separately triggers your workflow. Neither runs automatically."
    >
      <div className="flex flex-wrap gap-4">
        <Flag name="Slack" ready={access?.configured.slack} />
        <Flag name="n8n" ready={access?.configured.n8n} />
      </div>
      <Gate access={access} />
      {summary ? (
        <>
          <pre>{JSON.stringify(summary, null, 2)}</pre>
          {!t.ran && <p>There are no recorded workbench checks for this winner.</p>}
          <div className="flex flex-wrap gap-3">
            <button
              disabled={busy || !access?.operator || !access.configured.slack}
              className="btn-ink"
              onClick={() => send("slack")}
            >
              Request Slack review
            </button>
            <button
              disabled={busy || !access?.operator || !access.configured.n8n}
              className="btn-line"
              onClick={() => send("n8n")}
            >
              Trigger n8n
            </button>
          </div>
          {user && access?.configured.nango && (
            <details>
              <summary className="cursor-pointer underline">
                Append this decision to Google Sheets
              </summary>
              <div className="mt-4 space-y-3">
                <p>
                  Requires write permission and an existing worksheet for decisions. Appends seven
                  plain cells in the order above.
                </p>
                <button
                  className="btn-line"
                  disabled={busy}
                  onClick={() =>
                    run("Loading connections", async () => {
                      const choices = (await api<Account[]>("connections", {})).filter(
                        (a) => a.service === "sheets",
                      );
                      list(choices);
                      choose(choices[0]?.id ?? "");
                      if (!choices.length) throw Error("Connect Google Sheets under Import first.");
                    })
                  }
                >
                  Load Google accounts
                </button>
                {connection && (
                  <>
                    <label>
                      Account
                      <select value={connection} onChange={(e) => choose(e.target.value)}>
                        {options.map((a) => (
                          <option key={a.id}>{a.id}</option>
                        ))}
                      </select>
                    </label>
                    <Field name="Target spreadsheet ID" value={book} change={change} />
                    <Field name="Decisions worksheet" value={sheet} change={tab} />
                    <button
                      className="btn-line"
                      disabled={busy || !book || !sheet}
                      onClick={() => {
                        if (window.confirm("Append this summary to " + book + " / " + sheet + "?"))
                          void run("Appending decision", async () => {
                            set("");
                            const r = await api<{ range: string }>("append-review", {
                              book,
                              sheet,
                              connection,
                              ...summary,
                              confirm: true,
                            });
                            set("Row added at " + r.range);
                          });
                      }}
                    >
                      Append one row
                    </button>
                  </>
                )}
              </div>
            </details>
          )}
        </>
      ) : (
        <p>Pick a winner in the workbench first.</p>
      )}
      {p && <Open id={p.id} />}
      {feedback}
      {result && <p>{result}</p>}
    </Panel>
  );
}
function Developer() {
  const [task, describe] = useState(""),
    [result, save] = useState("");
  const { run, busy, feedback } = useAction();
  return (
    <Panel
      name="Call the lab"
      detail="Use the JavaScript SDK from your server. The public example below runs the local rules on the lab server with your brief. Keep all bearer keys on the server."
    >
      <pre>
        {'import { Lab } from "./lamoo.mjs"\nconst lab = new Lab({baseUrl: "' +
          "https://lamoo.app" +
          '"})\nconst capture = await lab.results()'}
      </pre>
      <div className="flex flex-wrap gap-2">
        <a className="btn-line" download href="/sdk/lamoo.mjs">
          Download SDK ↓
        </a>
        <a className="btn-line" href={guide}>
          API reference ↗
        </a>
        <a className="btn-line" href="/v1/results">
          View results JSON ↗
        </a>
      </div>
      <Field name="Task for the public API" value={task} change={describe} />
      <button
        disabled={busy || !task.trim()}
        className="btn-ink"
        onClick={() =>
          run("Generating", async () => {
            save("");
            save(JSON.stringify(await api("generate", { task }), null, 2));
          })
        }
      >
        POST /v1/generate
      </button>
      {feedback}
      {result && (
        <>
          <pre>{result}</pre>
          <button
            className="btn-line"
            onClick={() => download("designs.json", result, "application/json")}
          >
            Save designs ↓
          </button>
        </>
      )}
    </Panel>
  );
}

export function Connections() {
  const { user } = useUser();
  return <Desk key={user?.id ?? "guest"} />;
}
function Desk() {
  const [tab, change] = useState<(typeof sections)[number]>("Import");
  const [access, receive] = useState<Access>(),
    [fault, error] = useState(""),
    [refresh, retry] = useState(0);
  const [id, select] = useState("");
  const projects = sortedProjects(useLab());
  const project = projects.find((p) => p.id === id) ?? projects[0];
  useEffect(() => {
    const scope = getScope(),
      ctrl = new AbortController();
    error("");
    receive(undefined);
    void api<Access>("status", undefined, ctrl.signal)
      .then((v) => {
        if (!ctrl.signal.aborted && scope === getScope()) receive(v);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) error(e.message);
      });
    return () => ctrl.abort();
  }, [refresh]);
  const Active = { Import: ImportPanel, Compare, Inspect, Observe, Replay, Review, API: Developer }[
    tab
  ];
  const target = tab === "Compare" || tab === "Inspect" || tab === "Review";
  return (
    <main className="jack mx-auto max-w-[1240px] px-4 py-6 sm:px-8 sm:py-10">
      <header className="flex items-stretch justify-between gap-2 overflow-hidden bg-terminal text-terminal-foreground">
        <div className="flex flex-col justify-center gap-3 p-5 sm:p-9">
          <p className="label-mono !text-[#aaca94]">??? / connections</p>
          <h1 className="display-type text-4xl sm:text-6xl lg:text-7xl">
            Connect the lab<span className="text-signal">.</span>
          </h1>
          <p className="font-mono text-xs">
            {fault ||
              (!access
                ? "Checking setup…"
                : access.operator
                  ? "Operator session"
                  : "Public tools · personal connections")}{" "}
            <button
              className="cursor-pointer underline underline-offset-4"
              onClick={() => retry((n) => n + 1)}
            >
              Refresh
            </button>
          </p>
        </div>
        <img src={FRAMES[2]?.src} alt={FRAMES[2]?.alt} className="w-[30%] max-w-64 object-cover" />
      </header>
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav
          aria-label="Connection tools"
          className="grid grid-cols-2 gap-px border border-rule bg-rule sm:grid-cols-4 lg:grid-cols-1"
        >
          {sections.map((s, i) => (
            <button
              key={s}
              aria-pressed={tab === s}
              className={
                "flex cursor-pointer items-center justify-between gap-2 p-3 text-left font-mono text-sm hover:underline " +
                (tab === s ? "bg-ink text-background" : "bg-background")
              }
              onClick={() => change(s)}
            >
              <span>
                <span className="mr-3 text-signal">0{i + 1}</span>
                {s}
              </span>
              {tab === s ? "→" : ""}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          {(target || project) && (
            <div className="flex flex-col sm:flex-row sm:items-end gap-3 border border-rule p-4">
              {project ? (
                <>
                  <label className="min-w-0 flex-1">
                    Active project
                    <select value={project.id} onChange={(e) => select(e.target.value)}>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Open id={project.id} />
                </>
              ) : (
                <Link className="btn-line" to="/">
                  Create your first project ↗
                </Link>
              )}
            </div>
          )}
          <Active
            key={
              target
                ? project?.id + ":" + project?.currentRevision + ":" + project?.winner?.at
                : tab
            }
            project={project}
            access={access}
            select={select}
          />
          <p className="font-mono text-xs text-muted-foreground">
            Configured means the required settings are present. A live request checks access.{" "}
            <a className="underline" href={guide}>
              Connection guide ↗
            </a>
          </p>
        </div>
      </div>
    </main>
  );
}
