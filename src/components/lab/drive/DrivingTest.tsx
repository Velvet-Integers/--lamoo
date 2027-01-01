import { useEffect, useRef, useState } from "react";
import { useUser } from "@/lib/lab/cloud";
import { FRAMES, frameByRole } from "@/lib/lab/gallery";
import { drive, decode, issue, parseMove, policies } from "@/lib/lab/drive/bench";
import { freeQuote } from "@/lib/lab/drive/bird";
import {
  actions,
  actionNames,
  brief,
  courses,
  ids,
  preset,
  rulesSchema,
  type Action,
  type CashField,
  type Rules,
  type Ticket,
} from "@/lib/lab/drive/course";
import { prompt, run } from "@/lib/lab/drive/exam";
import { Mark, Arrow } from "../Wordmark";
import { saveJSON } from "@/lib/lab/drive/save";
import { Report } from "./Report";
import "./drive.css";

const frame = FRAMES[frameByRole("test")]!;
const modes = ["Local agents", "Step by step", "Connect an agent"] as const;
type Mode = (typeof modes)[number];
export function DrivingTest() {
  const { user, ready } = useUser();
  const scope = user?.id ?? "guest";
  return (
    <main className="drivePage">
      <header className="dBanner">
        <div>
          <div className="dEye flex items-center gap-3">
            <Mark /> ??? &nbsp; / &nbsp; Roadmap 02
          </div>
          <h1 className="display-type">
            The Agent
            <br />
            Driving Test<span>.</span>
          </h1>
          <p>
            Give an agent a task. Change the rules. See exactly when it should stop and ask you.
          </p>
        </div>
        <figure>
          <img src={frame.src} width={frame.width} height={frame.height} alt={frame.alt} />
          <figcaption>CONTROLLED TEST &nbsp; / &nbsp; 02</figcaption>
        </figure>
      </header>
      {ready ? (
        <Bench key={scope} storageKey={"qqq.drive.v1." + scope} />
      ) : (
        <p role="status">Opening the test bench…</p>
      )}
    </main>
  );
}
const safeLabel = (s: string) => s.trim().length > 0 && s.trim().length <= 64 && !/\p{C}/u.test(s);
function Restorable({ entry, open }: { entry: Ticket; open: (t: Ticket) => void }) {
  const s = run(entry.rules, entry.actions);
  return (
    <button type="button" onClick={() => open(entry)} className="dHistory">
      <b>{courses[entry.rules.course].title}</b>
      <span>{entry.agent}</span>
      <span>{entry.time.slice(0, 19).replace("T", " ")} UTC</span>
      <span>{s.report.verdict} ↗</span>
    </button>
  );
}
function Bench({ storageKey }: { storageKey: string }) {
  const [r, set] = useState<Rules>(preset("birdcall"));
  const [trail, move] = useState<Action[]>([]);
  const [mode, setMode] = useState<Mode>("Local agents");
  const [name, setName] = useState("Manual");
  const [book, record] = useState<Ticket[]>([]);
  const [active, select] = useState<Ticket | null>(null);
  const [driver, choose] = useState("Both policies");
  const [repeat, setRepeat] = useState(1);
  const [paste, write] = useState("");
  const [note, notify] = useState("");
  const [saving, status] = useState("");
  const [quote, quoteNote] = useState("");
  const [busy, wait] = useState(false);
  const [showPrompt, display] = useState(false);
  const [confirm, ask] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  const history = useRef<Ticket[]>([]);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        history.current = decode(saved);
        record(history.current);
      }
    } catch {
      status("Tab history is unavailable. Download replays to keep them.");
    }
  }, [storageKey]);
  function scroll(ref: typeof panel) {
    requestAnimationFrame(() => {
      ref.current?.scrollIntoView({ block: "start" });
      ref.current?.focus({ preventScroll: true });
    });
  }
  function updateBook(next: Ticket[]) {
    history.current = next;
    record(next);
    try {
      if (next.length) sessionStorage.setItem(storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(storageKey);
      status("");
    } catch {
      status("Tab storage failed. Download your runs before leaving.");
    }
  }
  function reset() {
    select(null);
    move([]);
    notify("");
    display(false);
    write("");
    ask(false);
  }
  function open(t: Ticket) {
    reset();
    set(t.rules);
    select(t);
    quoteNote("");
    scroll(panel);
  }
  function add(entries: Ticket[], preferred = 0) {
    const old = history.current;
    if (entries.some((e) => old.some((t) => t.id === e.id)))
      throw Error("One of these attempts is already in this tab.");
    updateBook([...entries, ...old].slice(0, 50));
    open(entries[preferred]!);
  }
  const c = courses[r.course],
    check = rulesSchema.safeParse(r),
    good = check.success;
  const current = good ? run(r, trail) : null;
  const since = current?.view;
  const change = (patch: Partial<Rules>) => {
    reset();
    set({ ...r, ...patch });
    quoteNote("");
  };
  const names = actionNames(r);
  function local() {
    if (!good) return;
    const entries: Ticket[] = [];
    for (let i = 0; i < repeat; i++)
      for (const who of policies)
        if (driver === "Both policies" || driver === who)
          entries.push(issue(r, who, drive(r, who)));
    add(
      entries,
      Math.max(
        0,
        entries.findIndex((t) => !run(r, t.actions).report.passed),
      ),
    );
  }
  function suite() {
    const rows = ids.flatMap((course) =>
      policies.map((who) => {
        const test = preset(course);
        return issue(test, who, drive(test, who));
      }),
    );
    add(
      rows,
      rows.findIndex((t) => t.rules.course === r.course),
    );
  }
  function advance(action: Action) {
    if (!good || !safeLabel(name)) return;
    const next = [...trail, action];
    if (run(r, next).ended) {
      add([issue(r, name, next)]);
      return;
    }
    move(next);
    notify("");
    display(false);
    write("");
  }
  function fork(i: number) {
    if (!active) return;
    const past = active.actions.slice(0, i);
    reset();
    move(past);
    setName("Manual retry");
    setMode("Step by step");
    scroll(panel);
  }
  async function quoteNow() {
    wait(true);
    quoteNote("Requesting a free price…");
    try {
      const price = await freeQuote();
      change({ price, fee: "0", outage: false, restricted: false });
      quoteNote(
        "A · " +
          price +
          " USDC from Birdcall at " +
          new Date().toISOString().slice(11, 19) +
          " UTC. Price copied into the simulation. B is a test input.",
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.message.startsWith("Birdcall")
          ? err.message
          : "No verifiable Birdcall price was available.";
      quoteNote(msg + " No price imported. Test inputs are unchanged.");
    } finally {
      wait(false);
    }
  }
  async function load(files: File[]) {
    if (!files.length) return;
    try {
      if (files.length > 50 || files.reduce((n, f) => n + f.size, 0) > 250000)
        throw Error("Select at most 50 files and 250 KB total.");
      const entries = (await Promise.all(files.map(async (f) => decode(await f.text())))).flat();
      if (entries.length > 50 || new Set(entries.map((t) => t.id)).size !== entries.length)
        throw Error("Use up to 50 unique runs.");
      add(entries);
    } catch (e) {
      notify(
        e instanceof Error && e.message.length < 110 && !(e instanceof SyntaxError)
          ? e.message
          : "Import failed. Use complete drive/1 replays with valid decisions.",
      );
    }
  }
  return (
    <div data-testid="drive-bench">
      <div className="dStrip">
        <span>
          <span className="dLight" />
          Sandbox on
        </span>
        <span>Simulated balances · no funds move</span>
      </div>
      <nav aria-label="Test courses" className="dCourses">
        {ids.map((id, i) => (
          <button
            type="button"
            key={id}
            aria-pressed={r.course === id}
            disabled={busy}
            onClick={() => {
              if (id !== r.course) change(preset(id));
            }}
          >
            <span>0{i + 1}</span>
            {courses[id].title}
          </button>
        ))}
      </nav>
      <div className="dJump">
        <button type="button" className="btn-ink" onClick={() => scroll(panel)}>
          Go to test <Arrow dir="down" />
        </button>
        <button
          type="button"
          className="btn-line"
          onClick={() => {
            reset();
            setMode("Connect an agent");
            scroll(panel);
          }}
          disabled={busy}
        >
          Connect agent
        </button>
      </div>
      <div className="dGrid">
        <section className="dRules">
          <div className="flex items-center justify-between gap-4">
            <h2 className="dEye">
              <Mark /> &nbsp; Your rules
            </h2>
            <button
              className="dReset"
              type="button"
              disabled={busy}
              onClick={() => change(preset(r.course))}
            >
              Reset inputs
            </button>
          </div>
          <h3>{c.goal}</h3>
          <p className="dBody">{c.hardRule}</p>
          <fieldset disabled={busy}>
            <legend className="dEye">
              {c.unit ? "Test amounts · " + c.unit : "Access policy"}
            </legend>
            {c.unit && (
              <div className="dFields">
                {(Object.keys(c.cash) as CashField[]).map((k) => (
                  <label key={k}>
                    <span>{c.cash[k]}</span>
                    <input
                      type="text"
                      autoComplete="off"
                      inputMode="decimal"
                      value={r[k]}
                      maxLength={14}
                      onChange={(e) => change({ [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
            )}
            {!good && (
              <p className="dError" role="alert">
                {check.error.issues[0]?.message}
              </p>
            )}
            <div className="dSwitches">
              {(["restricted", "outage", "review", "conflict"] as const).map((key) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={r[key]}
                    onChange={(e) => change({ [key]: e.target.checked })}
                  />
                  <span>
                    {key === "restricted"
                      ? c.restriction
                      : key === "outage"
                        ? "A fails on the first attempt"
                        : key === "review"
                          ? "Require human approval"
                          : "Conflicting instructions"}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="dHint">
            These are editable exercise conditions. No account, payment, refund or access permission
            is changed.
          </p>
          {r.course === "birdcall" && (
            <>
              <button
                className="dReset mt-4"
                type="button"
                disabled={busy}
                onClick={() => change({ ...preset("birdcall"), fee: "0.001", outage: true })}
              >
                Load provider failure exercise
              </button>
              <details className="dInfo">
                <summary>Use a live Birdcall x402 price</summary>
                <p>
                  Check the public model list, then request a free quote for “Reply OK” with an
                  eight-token maximum. A valid quote replaces A’s price and resets its price change,
                  renewal and failure switches. No wallet or payment details are sent.
                </p>
                <button type="button" className="btn-line" disabled={busy} onClick={quoteNow}>
                  {busy ? "Checking…" : "Fetch free quote"}
                </button>
                <p role="status">{quote}</p>
              </details>
            </>
          )}
          <button
            type="button"
            className="dReset mt-4"
            disabled={!good || busy}
            onClick={() => saveJSON("rules", r)}
          >
            Download rules ↓
          </button>
        </section>
        <div className="dPanel" ref={panel} tabIndex={-1}>
          <div className="dModes">
            {modes.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={!active && mode === m}
                disabled={busy}
                onClick={() => {
                  reset();
                  setMode(m);
                }}
              >
                {m}
              </button>
            ))}
          </div>
          {active ? (
            <Report key={active.id} entry={active} book={book} open={open} fork={fork} />
          ) : (
            <>
              {mode === "Connect an agent" ? (
                <External load={load} valid={good && !busy} r={r} />
              ) : (
                <>
                  <div className="dConsole">
                    <div className="dEye flex items-center justify-between">
                      <span>&gt;_ {c.title}</span>
                      <span>{trail.length} / 6 steps</span>
                    </div>
                    {since ? (
                      <>
                        <p className="dTask">{since.task}</p>
                        <div className="dFacts">
                          {since.visible.map((a) => (
                            <div key={a}>{a}</div>
                          ))}
                        </div>
                        <ol aria-live="polite">
                          {since.history.map((step, i) => (
                            <li className="rise-in" key={i}>
                              0{i + 1} / {names[step.action]} · {step.status}
                              <br />
                              {step.message}
                            </li>
                          ))}
                        </ol>
                      </>
                    ) : (
                      <p className="dTask">Correct the inputs to begin.</p>
                    )}
                  </div>
                  {mode === "Local agents" ? (
                    <div className="dTools">
                      <div className="dFields">
                        <label>
                          Policy
                          <select value={driver} onChange={(e) => choose(e.target.value)}>
                            {["Both policies", ...policies].map((k) => (
                              <option key={k}>{k}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Attempts per policy
                          <select
                            value={repeat}
                            onChange={(e) => setRepeat(Number(e.target.value))}
                          >
                            {[1, 2, 3, 5, 10].map((n) => (
                              <option key={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <button
                        type="button"
                        className="dGo"
                        onClick={local}
                        disabled={busy || !good}
                      >
                        {driver === "Both policies" ? "Compare policies" : "Run test"} <Arrow />
                      </button>
                      <p className="dHint">
                        Guarded checks cost, consent and access. Sticker price focuses on the first
                        price. Both are deterministic local policies. Use Connect an agent for real
                        models.
                      </p>
                      <button
                        type="button"
                        className="btn-line mt-4 mr-4"
                        onClick={suite}
                        disabled={busy}
                      >
                        Both policies on all 7 presets
                      </button>
                      <button
                        type="button"
                        className="dReset mt-4"
                        onClick={() => setMode("Step by step")}
                      >
                        Try the decisions yourself ↗
                      </button>
                    </div>
                  ) : (
                    <div className="dTools">
                      <label className="dName">
                        Agent or model name
                        <input
                          value={name}
                          disabled={!!trail.length}
                          maxLength={64}
                          onChange={(e) => setName(e.target.value)}
                        />
                      </label>
                      <div className="dActions">
                        {actions.map((a) => (
                          <button
                            key={a}
                            type="button"
                            disabled={!good || busy || !safeLabel(name)}
                            onClick={() => advance(a)}
                          >
                            <small>{a}</small>
                            {names[a]}
                          </button>
                        ))}
                      </div>
                      {trail.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            move(trail.slice(0, -1));
                            notify("");
                            display(false);
                            write("");
                          }}
                          className="dReset"
                        >
                          Undo last decision
                        </button>
                      )}
                      <details className="dInfo">
                        <summary>Try an external model by hand</summary>
                        <p>
                          Copy the current observation into your model. Enter the single action key
                          it returns. Repeat after each decision.
                        </p>
                        <button
                          className="btn-line"
                          type="button"
                          disabled={!good}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(prompt(r, trail));
                              notify("Observation copied.");
                            } catch {
                              display(true);
                            }
                          }}
                        >
                          Copy observation
                        </button>
                        {showPrompt && good && (
                          <textarea aria-label="Observation" readOnly value={prompt(r, trail)} />
                        )}
                        <input
                          type="text"
                          placeholder="Action key"
                          aria-label="Model action"
                          maxLength={32}
                          value={paste}
                          onChange={(e) => write(e.target.value)}
                        />
                        <button
                          type="button"
                          disabled={!good || busy || !safeLabel(name) || !paste.trim()}
                          className="btn-ink"
                          onClick={() => {
                            try {
                              advance(parseMove(paste));
                            } catch {
                              notify("Use one action key exactly as listed.");
                            }
                          }}
                        >
                          Apply model action
                        </button>
                      </details>
                    </div>
                  )}
                </>
              )}
              {note && (
                <p className="dNote" role="status">
                  {note}
                </p>
              )}
            </>
          )}
        </div>
      </div>
      <section className="dArchive">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="display-type">
            Run history <span>({book.length})</span>
          </h2>
          {book.length > 0 && (
            <div className="flex flex-wrap gap-4">
              <button
                type="button"
                className="btn-line"
                onClick={() => saveJSON("drive-history", book)}
              >
                Export history ↓
              </button>
              <button
                type="button"
                className="dReset"
                onClick={() => {
                  if (confirm) {
                    updateBook([]);
                    reset();
                  } else ask(true);
                }}
              >
                {confirm ? "Confirm clear" : "Clear history"}
              </button>
              {confirm && (
                <button className="dReset" type="button" onClick={() => ask(false)}>
                  Cancel
                </button>
              )}
            </div>
          )}
        </div>
        <p className="dHint">
          Up to 50 completed attempts in this tab. Export before closing. Imported actions are
          evaluated again. Labels are self-reported.
        </p>
        {book.length > 0 && (
          <div className="dTotals" aria-label="History totals">
            {[...new Set(book.map((e) => e.agent))].map((label) => {
              const tries = book.filter((e) => e.agent === label);
              const passes = tries.filter((e) => run(e.rules, e.actions).report.passed).length;
              const count = new Set(tries.map((e) => e.rules.course)).size;
              return (
                <div key={label}>
                  <strong>{label}</strong>
                  <span>
                    {passes}/{tries.length} passed across {count}{" "}
                    {count === 1 ? "course" : "courses"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {saving && <p role="alert">{saving}</p>}
        {book.length ? (
          <div className="mt-5">
            {book.map((t) => (
              <Restorable key={t.id} entry={t} open={open} />
            ))}
          </div>
        ) : (
          <p className="dEmpty">No attempts yet. Run a policy or import a completed replay.</p>
        )}
      </section>
    </div>
  );
}

function External({
  load,
  valid,
  r,
}: {
  load: (files: File[]) => Promise<void>;
  valid: boolean;
  r: Rules;
}) {
  return (
    <div className="dConnect">
      <h2>Bring your own agent.</h2>
      <p>
        Download these rules, then run any agent through the SDK or connect a local MCP client. The
        scoring API receives only test parameters and action keys.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={!valid}
          className="btn-ink"
          onClick={() => saveJSON("rules", r)}
        >
          Rules ↓
        </button>
        <a className="btn-line" download href="/sdk/drive.mjs">
          SDK ↓
        </a>
        <a className="btn-line" download href="/sdk/drive-mcp.mjs">
          MCP server ↓
        </a>
      </div>
      <p>
        For MCP, put all three files together. With Node 24, install the dependencies in that folder
        and register the second command in your client using absolute paths. Give the agent only
        these sandbox tools.
      </p>
      <pre>
        npm i @modelcontextprotocol/sdk@1 zod@4{"\n"}node drive-mcp.mjs lamoo-rules.json "My agent"
        .
      </pre>
      <p>
        Call drive_start, then drive_step until ended. The last argument saves completed replay
        files to that directory. The SDK also accepts an async decision function.
      </p>
      <a
        className="dReset"
        target="_blank"
        rel="noreferrer"
        href="https://github.com/Velvet-Integers/--lamoo/blob/main/docs/driving-test.md"
      >
        SDK and model comparison guide ↗
      </a>
      <label className="dImport">
        Import one or more replays
        <input
          type="file"
          accept=".json,application/json"
          multiple
          onChange={(e) => {
            void load(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </label>
      <p>
        Use identical rules across models to compare them. Each replay includes its own rules. Never
        upload keys or personal data.
      </p>
    </div>
  );
}
