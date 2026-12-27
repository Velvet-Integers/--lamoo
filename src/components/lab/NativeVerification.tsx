import { useEffect, useRef, useState } from "react";
import { download } from "@/lib/lab/csv";
import {
  bindReceipt,
  repo,
  runLocal,
  survey,
  type Proof,
  type HistoryReplay,
  type Receipt,
} from "@/lib/lab/native";
import type { Port } from "@/lib/sol2lean/port";

const num = (n: number) => n.toLocaleString("en-US");
const eyebrow = "font-mono text-xs tracking-widest uppercase";
const link = "underline underline-offset-4";
const ghost =
  "border border-current/50 px-3 py-2 font-mono text-xs hover:bg-white/10 disabled:opacity-50";
const terminal = "min-w-0 bg-terminal text-terminal-foreground p-5 sm:p-7";
const mint = "text-[#b5e395]";
const ember = "text-[#ffa25f]";
const when = (s: string) => s.slice(0, 16).replace("T", " ") + " UTC";
const steps = repo + "/blob/main/tools/sol2lean/README.md#run-native-checks";
function ProofPanel({ p }: { p: Proof }) {
  return (
    <article className="min-w-0 flex-1 border-t border-white/20 pt-4">
      <p className="font-mono text-sm">
        {p.module} · Lean {p.lean}
      </p>
      <div className={"my-2 font-mono text-3xl " + (p.checked ? mint : ember)}>
        {p.checked}
        <span className="text-white/50"> / {p.fields}</span>
      </div>
      <p className="text-sm">
        {p.checked ? "Fields with checked theorems" : "No field theorems checked"}
      </p>
      <details className="mt-3 text-sm wrap-anywhere">
        <summary className="cursor-pointer">Proof inventory</summary>
        <p className="mt-3">
          {when(p.checkedAt)} · {p.holes} open translation holes
        </p>
        {p.theorems.map((t) => (
          <div key={t.name} className="mt-3">
            <code className={mint}>{t.name}</code>
            <p>Dependencies · {t.axioms.join(", ") || "none"}</p>
          </div>
        ))}
        {p.uncovered.map((t) => (
          <p key={t} className={"mt-2 " + ember}>
            Uncovered · {t}
          </p>
        ))}
        <p className="mt-4">Source digests · SHA-256</p>
        {Object.entries(p.hashes).map(([k, v]) => (
          <p className="mt-2 font-mono text-xs" key={k}>
            {k}
            <br />
            {v}
          </p>
        ))}
      </details>
    </article>
  );
}
function ReplayPanel({ r, reference }: { r: HistoryReplay; reference: boolean }) {
  const a = r.baseline,
    b = r.comparison;
  const status = {
    matched: "Local match",
    limited: "Limited fidelity",
    differences: "Differences found",
    inconclusive: "Inconclusive",
  }[r.status];
  return (
    <section className={terminal}>
      <div className={"flex flex-wrap justify-between gap-3 " + eyebrow}>
        <span>02 / Solana replay</span>
        <span className={r.status === "matched" ? mint : ember}>{status}</span>
      </div>
      <div className="mt-4 flex flex-wrap items-baseline gap-x-3">
        <p className="font-mono text-[clamp(1.6rem,3vw,2.65rem)]">
          {b ? num(b.ab_match) + " / " + num(b.transactions) : "Stopped"}
        </p>
        <p className="text-sm">{b ? "local matches" : "at baseline"}</p>
      </div>
      <p className="mt-2 text-sm leading-relaxed">
        {reference ? "Serum Multisig" : "Your program"} ·{" "}
        {r.origin === "archive"
          ? "Offline archive"
          : r.rpcTransactions === r.signatures
            ? "Finalized mainnet history"
            : "Mainnet archive + RPC refresh"}{" "}
        · through slot {num(r.lastSlot)}. {num(a.skipped_deployment)} deployment records skipped.
      </p>
      <dl className="mt-4 space-y-2 border-y border-white/20 py-4 text-sm">
        {(
          [
            ["Original vs original", a.ab_match],
            ["Historical outcomes reproduced", a.fidelity],
            ["Lamport changes reproduced", a.lamports],
          ] as const
        ).map(([label, value]) => (
          <div className="flex flex-wrap justify-between gap-x-2" key={label}>
            <dt>{label}</dt>
            <dd className={"font-mono " + (value === a.transactions ? mint : ember)}>
              {num(value)} / {num(a.transactions)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm">
        {a.stubs.length} external programs stubbed · {num(a.token_checked)} token balance checks.{" "}
        {r.reason}
      </p>
      <details className="mt-4 text-sm wrap-anywhere">
        <summary className="cursor-pointer">Inspect the run</summary>
        <div className="mt-3 space-y-3 font-mono text-xs">
          <p>
            Finished {when(r.finishedAt)} · {r.origin}
          </p>
          <p>
            {num(r.signatures)} signatures · {num(r.rpcTransactions)} RPC transactions fetched ·{" "}
            {num(a.skipped_missing)} missing · {num(a.earlier)} earlier
          </p>
          <p>
            Slots {r.firstSlot} to {r.lastSlot}
          </p>
          <p>
            <a
              className={link}
              href={"https://explorer.solana.com/address/" + r.program}
              target="_blank"
              rel="noreferrer"
            >
              Program ↗
            </a>{" "}
            {r.program}
          </p>
          <p>
            <a
              className={link}
              href={"https://explorer.solana.com/tx/" + r.headSignature}
              target="_blank"
              rel="noreferrer"
            >
              Latest transaction ↗
            </a>{" "}
            {r.headSignature}
          </p>
          <p>ELF hashes exclude trailing zero padding.</p>
          <p>Original ELF · {r.originalHash}</p>
          <p>Candidate ELF · {r.candidateHash}</p>
          <p>History · {r.historyHash}</p>
          {b && (
            <p>
              Known gaps · {b.ab_known_gap} · Token programs · {b.token_programs}
            </p>
          )}
        </div>
      </details>
    </section>
  );
}

export default function NativeVerification({ port, program }: { port?: Port; program?: string }) {
  const [data, setData] = useState<Receipt>();
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [key, setKey] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const sample = !port || (program === survey && port?.name === "SurveyDesk");
  const runner =
    "npm run sol2lean:native -- serve" +
    (sample ? "" : " --model model.json --module " + port?.name);
  useEffect(() => {
    const abort = new AbortController();
    if (sample) {
      fetch("/sol2lean/native.json", { signal: abort.signal })
        .then((r) => {
          if (!r.ok) throw Error("Published receipt unavailable.");
          return r.json();
        })
        .then((v) => bindReceipt(v, program, port))
        .then((r) => {
          if (!abort.signal.aborted) {
            setData(r);
            setLabel("Published snapshot");
          }
        })
        .catch(() => {
          if (!abort.signal.aborted)
            setError("No matching snapshot. Run the local checks or import a receipt.");
        });
      controller.current = abort;
    }
    return () => {
      abort.abort();
      controller.current?.abort();
    };
  }, [port, program, sample]);
  async function load(local?: File) {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setError("");
    setStatus(local ? "Checking receipt…" : "Contacting local runner…");
    try {
      if (local && local.size > 1_500_000) throw Error("Choose native.json under 1.5 MB.");
      const value = local
        ? JSON.parse(await local.text())
        : await runLocal(key.trim(), c.signal, setStatus);
      const result = await bindReceipt(value, program, port);
      if (!c.signal.aborted) {
        setData(result);
        setLabel(local ? "Imported · self-reported" : "Local runner");
      }
    } catch (e) {
      if (!c.signal.aborted)
        setError(
          e instanceof TypeError
            ? "Cannot reach the local runner. Start it below and allow local network access, or import native.json."
            : e instanceof Error
              ? e.message
              : "Run failed.",
        );
    } finally {
      if (!c.signal.aborted) setStatus("");
    }
  }
  return (
    <section className="my-8 min-w-0" aria-label="Native verification">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Native verification</h2>
        <a
          href={repo + "/actions/workflows/native.yml"}
          target="_blank"
          rel="noreferrer"
          className={link + " text-sm"}
        >
          Scheduled runs on GitHub ↗
        </a>
      </div>
      <div className="bg-terminal text-terminal-foreground">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/20 px-5 py-4 sm:px-7">
          <span className={eyebrow}>
            {label || "Awaiting receipt"}
            {data && " · " + when(data.replay?.finishedAt || data.proof!.checkedAt)}
          </span>
          <div className="flex flex-wrap gap-2">
            {data && (
              <button
                className={ghost}
                onClick={() =>
                  download("native.json", JSON.stringify(data, null, 2), "application/json")
                }
              >
                Save JSON ↓
              </button>
            )}
            <input
              type="file"
              ref={file}
              aria-label="Native receipt"
              hidden
              accept="application/json,.json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void load(f);
              }}
            />
            <button className={ghost} disabled={!!status} onClick={() => file.current?.click()}>
              Import receipt ↑
            </button>
          </div>
        </div>
        {data && (
          <div
            className={
              "grid gap-px bg-white/20 " + (data.proof && data.replay ? "lg:grid-cols-2" : "")
            }
          >
            {data.proof && (
              <section className={terminal}>
                <p className={eyebrow}>01 / Lean kernel</p>
                <h3 className="mt-4 text-xl font-bold">
                  {port ? "Source digests match this port" : "Account constraints"}
                </h3>
                <p className="mt-2 text-sm leading-relaxed">
                  Lean checks the generated field theorems and lists their axioms. Handler logic and
                  uncovered fields remain outside these proofs.
                </p>
                <div className="mt-5 flex flex-col gap-6 sm:flex-row">
                  <ProofPanel p={data.proof} />
                  {data.serum && <ProofPanel p={data.serum} />}
                </div>
                {data.proof.program === survey && (
                  <p className="mt-5 text-sm text-white/75">
                    Survey Desk is undeployed.{" "}
                    {data.serum
                      ? "Only Serum Multisig has a mainnet comparison here."
                      : "This example supports proof checks only."}
                  </p>
                )}
              </section>
            )}
            {data.replay && <ReplayPanel r={data.replay} reference={!!data.serum} />}
          </div>
        )}
        <details className="border-t border-white/20 px-5 py-5 sm:px-7" open={!sample}>
          <summary className={"cursor-pointer font-mono text-sm " + mint}>
            Run on this computer
          </summary>
          <div className="mt-4 grid gap-5 text-sm lg:grid-cols-2">
            <div>
              <p>
                From the{" "}
                <a href={steps} className={link} target="_blank" rel="noreferrer">
                  repository ↗
                </a>
                , run setup once, then start the runner.{" "}
                {sample
                  ? "It checks both examples and replays Serum locally."
                  : "To replay your own deployed program, append --candidate ./port.so to serve."}
              </p>
              <pre className="mt-3 whitespace-pre-wrap bg-black/25 p-3 text-xs wrap-anywhere">
                npm run sol2lean:native -- setup{"\n"}
                {runner}
              </pre>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void load();
              }}
            >
              <label className="block">
                Local session key
                <input
                  className="my-2 block w-full border border-white/40 bg-transparent p-3 font-mono"
                  autoComplete="off"
                  type="password"
                  required
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                />
              </label>
              <button className={ghost} disabled={!!status}>
                Start native run
              </button>
              <p className="mt-3">
                Only the session key goes to 127.0.0.1. Your files stay local. Replay reads
                finalized history without signing or broadcasting.
              </p>
            </form>
          </div>
        </details>
      </div>
      {status && (
        <p role="status" className="mt-3 text-sm">
          {status}{" "}
          <button
            className={link}
            onClick={() => {
              controller.current?.abort();
              setStatus("");
              setError("Disconnected. The runner may still finish on your computer.");
            }}
          >
            Stop watching
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 border-l-2 border-signal pl-3 text-sm wrap-anywhere">
          {error}
          {data ? " The previous receipt remains visible." : ""}
        </p>
      )}
      <p className="mt-3 text-sm text-muted-foreground">
        Receipts describe individual runs. Imported JSON is unsigned. A replay covers only the
        recorded inputs and does not establish full equivalence.
      </p>
    </section>
  );
}
