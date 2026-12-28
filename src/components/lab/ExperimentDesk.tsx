import { useEffect, useState, useRef } from "react";
import { repo, runLocal } from "@/lib/lab/native";
import { download } from "@/lib/lab/csv";
import {
  bundleSchema,
  decodeRun,
  signature,
  verifyEvidence,
  type ExperimentRun,
} from "@/lib/lab/experiments";
const line =
  "border border-current/40 px-3 py-2 font-mono text-xs hover:bg-white/10 disabled:opacity-50";
const lime = "text-[#b5e395]",
  orange = "text-[#ffa25f]";
const field = "block w-full bg-black/20 font-mono text-sm mt-2 border border-white/30 px-3 py-3";
const link = "underline underline-offset-4";
const number = (n: number) => n.toLocaleString("en-US");
type Check = Awaited<ReturnType<typeof verifyEvidence>>;
const fileText = async (f: File) => {
  if (f.size > 2_000_000) throw Error("Use an evidence file under 2 MB.");
  return f.text();
};
function PaperDesk({ initial }: { initial: ExperimentRun }) {
  const [report, setReport] = useState(initial.bundle.report);
  const [files, setFiles] = useState(initial.bundle.files);
  const [check, setCheck] = useState<Check>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const change = () => {
    setCheck(undefined);
    setError("");
  };
  return (
    <div className="space-y-4">
      <h3 className="text-2xl font-bold">Check the evidence</h3>
      <p>
        Paperproof runs offline after the verifier loads. Edit a claim or choose your own report and
        supporting text files. Only the claims inside evidence tags are checked.
      </p>
      <label className="block">
        Report · Markdown
        <textarea
          className={field + " min-h-44"}
          value={report}
          disabled={pending}
          onChange={(e) => {
            change();
            setReport(e.target.value);
          }}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <label className={line + " cursor-pointer"}>
          Replace evidence files
          <input
            type="file"
            hidden
            multiple
            aria-label="Paperproof evidence files"
            disabled={pending}
            onChange={async (e) => {
              const chosen = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (!chosen.length) return;
              change();
              setPending(true);
              try {
                if (chosen.length > 64 || chosen.reduce((s, f) => s + f.size, 0) > 2_000_000)
                  throw Error("Choose up to 64 files totalling 2 MB.");
                if (new Set(chosen.map((f) => f.name)).size !== chosen.length)
                  throw Error("Use unique names.");
                setFiles(
                  Object.fromEntries(
                    await Promise.all(chosen.map(async (f) => [f.name, await f.text()])),
                  ),
                );
              } catch (e) {
                setError(String(e));
              } finally {
                setPending(false);
              }
            }}
          />
        </label>
        <button
          className={line}
          disabled={pending}
          onClick={() => {
            change();
            setReport(initial.bundle.report);
            setFiles(initial.bundle.files);
          }}
        >
          Restore run
        </button>
      </div>
      <p className="font-mono text-xs wrap-anywhere">{Object.keys(files).join(" · ")}</p>
      <button
        disabled={pending}
        className={"bg-[#b5e395] text-black px-4 py-3 font-bold"}
        onClick={async () => {
          setPending(true);
          change();
          try {
            setCheck(await verifyEvidence(bundleSchema.parse({ files, report })));
          } catch (e) {
            setError(e instanceof Error ? e.message : "Check failed");
          } finally {
            setPending(false);
          }
        }}
      >
        Verify claims
      </button>
      {error && (
        <p role="alert" className={orange}>
          {error}
        </p>
      )}
      {check && (
        <section className="space-y-2">
          <h4 role="status" className={check.exit === 0 ? lime : orange}>
            Paperproof {check.version} · {check.exit === 0 ? "Verified" : "Review required"}
          </h4>
          {check.claims.map((c, i) => (
            <p className="font-mono text-xs wrap-anywhere" key={i}>
              Line {c.line} · {c.status} · {c.detail}
            </p>
          ))}
          <button
            className={line}
            onClick={() =>
              download("paperproof-statement.json", check.statement, "application/json")
            }
          >
            Save statement ↓
          </button>
        </section>
      )}
    </div>
  );
}
export default function ExperimentDesk() {
  const [r, setRun] = useState<ExperimentRun>();
  const [label, setLabel] = useState("");
  const [tab, setTab] = useState(0);
  const [active, setActive] = useState(0);
  const [key, setKey] = useState("");
  const [sig, setSig] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Reading pinned run…");
  const controller = useRef<AbortController | null>(null);
  async function open(source?: "local" | File, sessionKey = "") {
    controller.current?.abort();
    const abort = (controller.current = new AbortController());
    setStatus("Checking report files…");
    setError("");
    try {
      const input =
        source === "local"
          ? await runLocal(sessionKey.trim(), abort.signal, setStatus)
          : source
            ? JSON.parse(await fileText(source))
            : await (await fetch("/experiments/latest.json", { signal: abort.signal })).json();
      const next = decodeRun(input);
      const proof = await verifyEvidence(next.bundle);
      if (proof.exit !== 0 || proof.summary["verified"] !== Object.keys(next.bundle.files).length)
        throw Error("Paperproof rejected the file claims.");
      if (abort.signal.aborted) return;
      setRun(next);
      if (source === "local") setKey("");
      setLabel(
        source === "local" ? "Paired computer" : source ? "Imported · unsigned" : "Published run",
      );
      setActive(0);
      setTab(0);
    } catch (e) {
      if (!abort.signal.aborted)
        setError(
          e instanceof TypeError
            ? "Cannot reach the engine. Check the network and session key."
            : e instanceof Error
              ? e.message.slice(0, 280)
              : "Run unavailable.",
        );
    } finally {
      if (!abort.signal.aborted) setStatus("");
    }
  }
  useEffect(() => {
    void open();
    return () => controller.current?.abort();
  }, []);
  const selected = r?.observations[active];
  const h = r?.history,
    v = h?.verification.original;
  const passed = r?.observations.filter((o) => o.verdict.passed).length;
  return (
    <section id="execution-lab" aria-label="Execution lab" className="mb-10 min-w-0 scroll-mt-20">
      <div className="flex flex-wrap gap-3 items-center justify-between mb-4">
        <h2 className="text-2xl font-bold">Execution lab</h2>
        <a className={link} href="/lean-check/index.html" target="_blank" rel="noreferrer">
          Open browser Lean ↗
        </a>
      </div>
      <div className="bg-terminal text-terminal-foreground p-5 sm:p-7 space-y-5 text-sm leading-relaxed">
        <nav className="flex flex-wrap gap-2" aria-label="Execution tools">
          {["Runtime comparison", "Transaction history", "Paperproof"].map((name, i) => (
            <button
              key={name}
              aria-pressed={tab === i}
              className={line + (tab === i ? " !bg-[#efeedd] text-black" : "")}
              onClick={() => setTab(i)}
            >
              {name}
            </button>
          ))}
        </nav>
        {status && <p role="status">{status}</p>}
        {error && (
          <p className={orange + " wrap-anywhere"} role="alert">
            {error}
            {r ? " Previous run still displayed." : ""}
          </p>
        )}
        {r && selected && h && v && (
          <>
            <div className={"flex flex-wrap gap-2 font-mono text-xs " + lime}>
              <span>
                {label} · {new Date(r.meta.checked).toISOString().slice(0, 16).replace("T", " ")}{" "}
                UTC
              </span>
              <span> / {Object.keys(r.bundle.files).length} file digests checked</span>
            </div>
            {tab === 0 && (
              <div className="grid gap-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] wrap-anywhere">
                <section className="min-w-0">
                  <h3 className="font-bold text-2xl">LiteSVM × Lean Client</h3>
                  <p className="mt-2 mb-4">
                    Solean ran the same program on two engines for each case. {passed} of{" "}
                    {r.observations.length} cases agreed within their stated tolerances.
                  </p>
                  {r.observations.map((o, i) => (
                    <button
                      onClick={() => setActive(i)}
                      key={i}
                      aria-pressed={active === i}
                      className={
                        "w-full flex gap-2 items-center justify-between border-t border-white/20 py-3 px-2 text-left font-mono text-xs " +
                        (i === active ? "bg-white/10" : "")
                      }
                    >
                      <span className="wrap-anywhere">{o.case.name}</span>
                      <span className={o.verdict.passed ? lime : orange}>
                        {o.verdict.passed ? "MATCH" : o.divergences.length + " DIFF"} ↗
                      </span>
                    </button>
                  ))}
                </section>
                <section className="min-w-0 border border-white/20 p-4 space-y-3 wrap-anywhere">
                  <h4 className="font-mono text-lg">{selected.case.name}</h4>
                  <p>
                    {selected.steps.compared} steps compared · {selected.config.cu_tolerance} CU
                    tolerance · {selected.tolerated.length} tolerated deltas
                  </p>
                  <p className="font-mono text-xs text-white/70">
                    Case SHA-256 · {selected.case.hash}
                  </p>
                  {selected.divergences.length === 0 ? (
                    <p className={lime}>No differences recorded in this case.</p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto">
                      {selected.divergences.map((d, i) => (
                        <div key={i} className="border-t border-white/20 py-2">
                          <p className={orange}>
                            Step {d.step + 1} · {d.kind.replaceAll("_", " ")}
                          </p>
                          <p className="font-mono text-xs">{d.account}</p>
                          <p>
                            LiteSVM {JSON.stringify(d.expected)} · Lean Client{" "}
                            {JSON.stringify(d.actual)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-white/70 text-xs">
                    These are controlled program executions. A difference can come from how a
                    runtime reports accounts. It does not establish a program defect.
                  </p>
                </section>
              </div>
            )}
            {tab === 1 && (
              <section className="space-y-4 min-w-0 wrap-anywhere">
                <h3 className="font-bold text-2xl">
                  {h.source === "recorded"
                    ? "Replay from recorded state"
                    : "Replay from TxLab history"}
                </h3>
                <p>
                  Agave {h.agave} · {h.slot ? "Slot " + number(h.slot) + " · " : ""}
                  {h.verification.status} · No current-state fallback
                </p>
                <a
                  className={"block font-mono text-xs " + link}
                  href={"https://explorer.solana.com/tx/" + h.signature}
                  target="_blank"
                  rel="noreferrer"
                >
                  {h.signature} ↗
                </a>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    [v.computeUnits, "Compute units"],
                    [v.endAccountStates, "Account end states"],
                    [v.instructionTrace.instructions, "Instructions"],
                    [v.immediateTokenAmounts, "Token amounts"],
                  ].map(([value, name]) => (
                    <div className="border border-white/20 p-4" key={name}>
                      <span className={"font-mono text-xl " + lime}>{number(Number(value))}</span>
                      <br />
                      {name}
                    </div>
                  ))}
                </div>
                <p>
                  {v.logs} log entries · {v.fee} lamports in fees · Instruction trace{" "}
                  {v.instructionTrace.status}
                </p>
                <p>
                  Independent of the Serum corpus above. SVM Replay re-executes this signed
                  transaction locally. Provider coverage varies by slot.
                </p>
                <label className="block">
                  Prepare a local command for another transaction
                  <input
                    className={field}
                    value={sig}
                    onChange={(e) => setSig(e.target.value.trim())}
                    spellCheck={false}
                    placeholder="Paste a mainnet signature"
                  />
                </label>
                {sig &&
                  (signature.test(sig) ? (
                    <code className="block bg-black/20 p-3">
                      npm run experiments -- serve --signature {sig}
                    </code>
                  ) : (
                    <p className={orange}>Enter a base58 signature, 64–88 characters.</p>
                  ))}
              </section>
            )}
            {tab === 2 && <PaperDesk key={r.meta.checked + r.bundle.report + label} initial={r} />}
            <p className="text-xs text-white/75">
              Digests check file contents. A self-reported bundle cannot establish who ran the
              programs.
            </p>
          </>
        )}
        <div className="border-t border-white/25 pt-4 flex flex-wrap gap-2">
          <label className={line + " cursor-pointer"}>
            Import run ↑
            <input
              type="file"
              hidden
              aria-label="Experiment bundle"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void open(f);
              }}
            />
          </label>
          {r && (
            <button
              className={line}
              onClick={() =>
                download("experiments.json", JSON.stringify(r.bundle, null, 2), "application/json")
              }
            >
              Save bundle ↓
            </button>
          )}
          <button className={line} onClick={() => void open()}>
            Restore published run
          </button>
        </div>
        <details className="space-y-3">
          <summary className={"cursor-pointer font-mono " + lime}>Pair an execution runner</summary>
          <p>
            Run these in the{" "}
            <a className={link} href={repo + "/tree/main/tools/experiments"}>
              GitHub checkout
            </a>{" "}
            on Linux. Use the signature command above to fetch other historical data. Stop the
            native proof runner first, since both use port 8765.
          </p>
          <pre className="whitespace-pre-wrap bg-black/25 p-3 text-xs wrap-anywhere">
            npm run experiments -- setup{"\n"}npm run experiments -- serve
          </pre>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void open("local", key);
            }}
          >
            <label>
              Execution session key
              <input
                className={field}
                type="password"
                autoComplete="off"
                required
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </label>
            <button className={line + " mt-3"} disabled={!!status}>
              Run comparison and history
            </button>
          </form>
          <a
            className={link}
            href={repo + "/actions/workflows/experiments.yml"}
            target="_blank"
            rel="noreferrer"
          >
            Run on GitHub or download a report ↗
          </a>
        </details>
      </div>
    </section>
  );
}
