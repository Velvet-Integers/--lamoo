import ExperimentDesk from "@/components/lab/ExperimentDesk";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import NativeVerification from "@/components/lab/NativeVerification";
import { Arrow, Label, Mark } from "@/components/lab/Wordmark";
import { download } from "@/lib/lab/csv";
import { startRun } from "@/lib/lab/engine";
import { createProject } from "@/lib/lab/store";
import { LIMITS } from "@/lib/lab/types";
import {
  filenames,
  modulePattern,
  readModel,
  readPort,
  readReplay,
  reviewDataset,
  revision,
  sourceUrl,
  suggestModule,
  type AnchorModel,
  type Port,
  type Replay,
} from "@/lib/sol2lean/port";

export const Route = createFileRoute("/sol2lean")({
  head: () => ({
    meta: [
      { title: "Solana ports · ???" },
      {
        name: "description",
        content:
          "Turn an Anchor program model into Lean 4 source, verify field theorems and replay Solana mainnet history locally.",
      },
    ],
  }),
  component: SolanaPorts,
});

type Input = { model: AnchorModel; raw: string };
const reason = (e: unknown) =>
  e instanceof SyntaxError
    ? "The file is not valid JSON."
    : e instanceof Error
      ? e.message
      : "Could not open this file.";
const button = "btn-line !py-3";
const eyebrow = "label-mono text-muted-foreground";
const actions = "flex flex-wrap gap-2";
const mainTitle = "display-type text-[clamp(2.8rem,6.2vw,6.1rem)] text-balance break-words";

function SolanaPorts() {
  const [input, setInput] = useState<Input>();
  const [moduleName, setModule] = useState("");
  const [status, setStatus] = useState("");
  const [port, setPort] = useState<Port>();
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const sequence = useRef(0);

  function stop() {
    sequence.current++;
    worker.current?.terminate();
    worker.current = null;
    window.clearTimeout(timer.current);
  }
  useEffect(() => () => stop(), []);
  function clear() {
    stop();
    setInput(undefined);
    setModule("");
    setPort(undefined);
    setStatus("");
    setError("");
  }
  function generate(source: Input, name: string) {
    stop();
    setError("");
    if (!modulePattern.test(name)) {
      setStatus("");
      setError("Start the module name with an uppercase letter. Use up to 48 letters or digits.");
      return;
    }
    const id = sequence.current;
    function fail(message: string) {
      if (id !== sequence.current) return;
      stop();
      setError(message);
      setStatus("");
    }
    try {
      const w = new Worker("/sol2lean/worker.js", { name: "sol2lean" });
      worker.current = w;
      setStatus("Loading the local Lean generator…");
      timer.current = window.setTimeout(
        () => fail("Runtime download timed out. Check the connection and retry."),
        120000,
      );
      w.onerror = () =>
        fail("The generator could not start. Check that workers and WebAssembly are enabled.");
      w.onmessage = ({ data }) => {
        if (id !== sequence.current) return;
        if (data.type === "running") {
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(
            () => fail("Generation took too long. Run the native generator for this model."),
            30000,
          );
          setStatus("Generating the Lean source and report…");
          return;
        }
        if (data.type !== "generated") {
          fail(data.message || "Generation failed.");
          return;
        }
        try {
          const next = readPort(name, data.files);
          stop();
          setPort(next);
          setStatus("");
          window.scrollTo(0, 0);
        } catch (e) {
          fail(reason(e));
        }
      };
      w.postMessage({ model: source.raw, moduleName: name });
    } catch (e) {
      fail(reason(e));
    }
  }
  async function load(file?: File) {
    clear();
    const id = sequence.current;
    try {
      if (file && file.size > LIMITS.fileBytes) throw Error("Choose a model under 1.5 MB.");
      setStatus("Reading the model…");
      const raw = file
        ? await file.text()
        : await fetch("/sol2lean/survey-desk.json").then((r) => {
            if (!r.ok) throw Error("The Survey Desk example is unavailable.");
            return r.text();
          });
      if (id !== sequence.current) return;
      const source = { raw, model: readModel(raw) };
      const name = suggestModule(source.model.name);
      setInput(source);
      setModule(name);
      setStatus("");
      if (!file) generate(source, name);
    } catch (e) {
      if (id === sequence.current) {
        setStatus("");
        setError(reason(e));
      }
    }
  }
  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-8 lg:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
        <span className="flex items-center gap-3">
          <Mark />
          <Label>Solana ports / Research preview</Label>
        </span>
        <a
          href={sourceUrl}
          className="label-mono underline underline-offset-4"
          target="_blank"
          rel="noreferrer"
        >
          sol2lean · {revision.slice(0, 7)} ↗
        </a>
      </div>
      {port && input ? (
        <Results port={port} model={input.model} reset={clear} />
      ) : (
        <>
          <section className="grid min-w-0 gap-8 py-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:py-16">
            <div className="min-w-0 self-center">
              <h1 className={mainTitle}>
                Anchor to
                <br />
                Lean 4<span className="text-signal">.</span>
              </h1>
              <p className="mt-6 max-w-[50ch] text-lg leading-relaxed">
                Bring a Solana program model. Generate the account checks and Lean source in your
                browser, then see which instruction bodies you still need to write.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <input
                  hidden
                  ref={picker}
                  aria-label="Select Anchor model"
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void load(f);
                  }}
                />
                <button
                  className="btn-ink !py-3"
                  disabled={!!status}
                  onClick={() => picker.current?.click()}
                >
                  Import model.json <Arrow />
                </button>
                <button className={button} onClick={() => void load()} disabled={!!status}>
                  Try Survey Desk
                </button>
                <a className={button} href="#execution-lab">
                  Execution lab ↓
                </a>
                <a className={button} href="#native-verification">
                  Native proofs ↓
                </a>
              </div>
              <p className="mt-4 max-w-[55ch] text-sm text-muted-foreground">
                Up to 1.5 MB. The first run loads about 12 MB of tools from this site. Your model
                stays on this device.
              </p>
              {input && !status && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    generate(input, moduleName);
                  }}
                  className="mt-5 flex flex-wrap items-end gap-2"
                >
                  <label className="min-w-0 flex-1">
                    <span className={eyebrow}>Lean module</span>
                    <input
                      required
                      maxLength={48}
                      className="field-line mt-2"
                      value={moduleName}
                      onChange={(e) => setModule(e.target.value)}
                    />
                  </label>
                  <button className="btn-ink !py-3">Generate Lean</button>
                </form>
              )}
              {status && (
                <div
                  role="status"
                  className="mt-4 flex flex-wrap items-center gap-3 font-mono text-sm"
                >
                  {status}
                  <button className="underline" onClick={clear}>
                    Cancel
                  </button>
                </div>
              )}
              {error && (
                <p
                  role="alert"
                  className="mt-5 border-l-2 border-signal pl-3 font-mono text-sm wrap-anywhere"
                >
                  {error}
                </p>
              )}
            </div>
            <div className="min-w-0 self-center overflow-hidden border border-ink bg-terminal text-terminal-foreground shadow-(--shadow-sheet)">
              <div className="flex items-center justify-between border-b border-terminal-rule p-4 font-mono text-xs tracking-widest uppercase">
                <span className="text-[#b5e395]">&gt;_ sol2lean</span>
                <span>Local mode</span>
              </div>
              <div className="relative bg-[#172016]">
                <img
                  className="h-48 w-full object-cover object-[center_45%] sm:h-60"
                  alt="The felt cow in the lab"
                  src="/frames/cow-wire.webp"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,transparent_0px,transparent_3px,#141c1422_4px)]"
                />
              </div>
              <div className="space-y-3 p-5 font-mono text-sm wrap-anywhere">
                <p>
                  <span className="text-[#b5e395]">01 / </span>
                  {input
                    ? input.model.name + " · Anchor " + input.model.anchor
                    : "Rust source → model.json"}
                </p>
                <p>
                  <span className="text-[#b5e395]">02 / </span>
                  {input
                    ? input.model.instructions.length + " instructions"
                    : "Generate Lean files and Report.json"}
                </p>
                <p>
                  <span className="text-[#ffa25f]">03 / </span>Verify proofs and replay mainnet
                  history
                </p>
              </div>
            </div>
          </section>
          <ExperimentDesk />
          <div id="native-verification" className="scroll-mt-20">
            <NativeVerification />
          </div>
          <section className="grid gap-7 border-y border-rule py-7 md:grid-cols-2">
            <div className="min-w-0">
              <h2 className="text-2xl font-bold">Start with a Rust crate</h2>
              <p className="my-3">
                From the ??? repository, point the included extractor at the folder containing the
                program’s Cargo.toml. Import the resulting model above.
              </p>
              <code className="block border border-rule bg-card p-4 font-mono text-sm wrap-anywhere">
                npm run sol2lean:model -- ./path/to/program -o model.json
              </code>
              <p className="mt-3 text-sm text-muted-foreground">
                Requires Rust and Cargo. An Anchor IDL alone lacks source constraints.
              </p>
            </div>
            <div>
              <h2 className="text-2xl font-bold">What still needs testing?</h2>
              <p className="my-3">
                After generation, open D · Native to check the field theorems. Implement your
                handlers and compile a candidate before replaying your own deployed program.
              </p>
              <p>
                The example uses an actual two-instruction Anchor crate for opening a survey and
                marking it ready. It runs without a wallet or RPC.
              </p>
              <a
                className="mt-4 inline-block underline underline-offset-4"
                href="/sol2lean/survey-desk.json"
                download
              >
                Download example model
              </a>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function Results({ port, model, reset }: { port: Port; model: AnchorModel; reset: () => void }) {
  const nav = useNavigate();
  const { checks, holes, proofs } = port.report;
  const [view, setView] = useState("Review");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [file, setFile] = useState<(typeof filenames)[number]>("Handlers.lean");
  const [saving, setSaving] = useState(false);
  const displayed = checks.filter((c) =>
    [c.id, c.instruction, c.account, c.constraint, c.error].some((s) =>
      s.toLowerCase().includes(filter.trim().toLowerCase()),
    ),
  );
  async function save() {
    setError("");
    setSaving(true);
    try {
      const { downloadPort } = await import("@/lib/sol2lean/archive");
      await downloadPort(port);
    } catch (e) {
      setError(reason(e));
    } finally {
      setSaving(false);
    }
  }
  function send() {
    try {
      const dataset = reviewDataset(port);
      const project = createProject({ task: "Review " + port.name + " port", dataset });
      void startRun(project.id, { kind: "local" });
      void nav({ to: "/lab/$id", params: { id: project.id } });
    } catch (e) {
      setError(reason(e));
    }
  }
  return (
    <div className="min-w-0 py-7">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <h1 className="display-type text-[clamp(2.5rem,5vw,5rem)] wrap-anywhere">{port.name}</h1>
          <p className="mt-3 font-mono text-xs wrap-anywhere">
            Anchor {model.anchor} / profile {port.report.profile} / {model.program_id}
          </p>
        </div>
        <div className={actions}>
          <button onClick={reset} className={button}>
            New model
          </button>
          <button className="btn-ink" disabled={saving} onClick={() => void save()}>
            {saving ? "Packing…" : "Download ZIP ↓"}
          </button>
        </div>
      </div>
      <div className="mt-7 grid grid-cols-2 gap-px border border-ink bg-ink sm:grid-cols-4">
        {[
          [checks.length, "Generated checks"],
          [port.handlers.length, "Handler stubs"],
          [holes.length, "Untranslated constraints"],
          [proofs.fields_with_theorem + " / " + proofs.fields, "Field functions with theorems"],
        ].map(([n, title]) => (
          <div key={title} className="min-w-0 bg-terminal px-4 py-5 text-terminal-foreground">
            <div className="font-mono text-3xl text-[#b5e395] sm:text-4xl">{n}</div>
            <p className="mt-2 text-sm">{title}</p>
          </div>
        ))}
      </div>
      <p className="mt-4 border-l-2 border-signal pl-3 text-sm">
        Source generated. Open D · Native to match a proof receipt or start a local run.
      </p>
      {error && (
        <p role="alert" className="my-4 text-signal">
          {error}
        </p>
      )}
      <div className="mt-7 flex flex-wrap gap-2 border-b border-ink">
        {["Review", "Source", "Replay", "Native"].map((s, i) => (
          <button
            key={s}
            className={
              "border border-b-0 px-3 py-3 font-mono text-sm " +
              (s === view ? "border-ink bg-ink text-paper" : "border-transparent")
            }
            aria-pressed={s === view}
            onClick={() => setView(s)}
          >
            {["A", "B", "C", "D"][i]} · {s}
          </button>
        ))}
      </div>
      <div hidden={view !== "Review"}>
        <div className="mt-6 grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-bold">Account checks</h2>
              <input
                type="search"
                aria-label="Filter checks"
                placeholder="Filter checks"
                className="w-full border border-ink bg-card px-3 py-2 font-mono text-sm sm:w-56"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
            <div className="max-h-[34rem] overflow-auto border border-rule">
              <table className="block w-full text-left font-mono text-xs wrap-anywhere sm:table">
                <thead className="sticky top-0 hidden bg-sage sm:table-header-group">
                  <tr>
                    {["Instruction", "Account", "Constraint", "Error"].map((h) => (
                      <th key={h} className="px-2 py-3">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="block sm:table-row-group">
                  {displayed.map((c, i) => (
                    <tr
                      key={c.id + i}
                      className="block border-t border-rule bg-card py-2 sm:table-row sm:py-0"
                    >
                      {[c.instruction, c.account, c.constraint, c.error].map((v, k) => (
                        <td
                          className="grid grid-cols-[6rem_1fr] gap-1 px-3 py-1 align-top sm:table-cell sm:p-2"
                          key={k}
                        >
                          <span className="text-muted-foreground sm:hidden">
                            {["Instruction", "Account", "Constraint", "Error"][k]}
                          </span>
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!displayed.length && <p className="p-4 text-sm">No matching checks.</p>}
            </div>
          </div>
          <aside className="min-w-0">
            <h2 className="mb-4 text-2xl font-bold">Work left to do</h2>
            <ul className="max-h-72 divide-y divide-rule overflow-auto border-y border-rule font-mono text-sm wrap-anywhere">
              {port.handlers.map((h) => (
                <li className="py-2" key={h}>
                  Implement {h}
                </li>
              ))}
              {holes.map((h) => (
                <li key={h.name} className="py-2">
                  Translate {h.name}
                  <br />
                  <code>{h.expr}</code>
                  <br />
                  {h.why}
                </li>
              ))}
              {proofs.not_covered.map((f) => (
                <li key={f.function} className="py-2">
                  Review missing theorem for {f.function}
                </li>
              ))}
            </ul>
            <p className="mt-5 text-sm">
              Open the checks and remaining tasks as a local lab project. Only the review rows go to
              My work. Signed-in projects can sync to your account.
            </p>
            <button className="btn-ink mt-4" onClick={send}>
              Open review in lab <Arrow />
            </button>
          </aside>
        </div>
      </div>
      <div hidden={view !== "Source"}>
        <div className="my-4 flex flex-wrap items-center justify-between gap-3">
          <label className={eyebrow}>
            File{" "}
            <select
              className="ml-1 border border-ink bg-card p-2 text-ink"
              value={file}
              onChange={(e) => setFile(e.target.value as typeof file)}
            >
              {filenames
                .filter((n) => port.files[n])
                .map((n) => (
                  <option key={n}>{n}</option>
                ))}
            </select>
          </label>
          <button
            className={button}
            onClick={() =>
              download(
                file,
                port.files[file]!,
                file.endsWith(".json") ? "application/json" : "text/plain",
              )
            }
          >
            Save file ↓
          </button>
        </div>
        <pre
          className="max-h-[60vh] overflow-auto bg-terminal p-5 font-mono text-sm text-[#bef2a9]"
          tabIndex={0}
        >
          <code>{port.files[file]}</code>
        </pre>
      </div>
      <div hidden={view !== "Native"}>
        <NativeVerification port={port} program={model.program_id} />
      </div>
      <div hidden={view !== "Replay"}>
        <ReplayView program={model.program_id} />
      </div>
    </div>
  );
}
function ReplayView({ program }: { program: string }) {
  const [report, setReport] = useState<Replay>();
  const [error, setError] = useState("");
  const seq = useRef(0);
  async function read(file: File) {
    const id = ++seq.current;
    setError("");
    setReport(undefined);
    try {
      if (file.size > 25000000) throw Error("Choose a replay report under 25 MB.");
      const parsed = readReplay(await file.text(), program);
      if (id === seq.current) setReport(parsed);
    } catch (e) {
      if (id === seq.current) setError(reason(e));
    }
  }
  return (
    <section className="my-6">
      <h2 className="text-2xl font-bold">Compare replay results</h2>
      <p className="my-3 max-w-[75ch]">
        Import an existing <code>s2l-replay --json</code> report for this program. The figures come
        from your file. A matching program ID alone cannot identify the binaries or prove
        equivalence.
      </p>
      <label className="block max-w-full">
        <span className={eyebrow}>Replay report · 25 MB max</span>
        <input
          type="file"
          accept=".json,application/json"
          className="my-2 block max-w-full border border-rule bg-card p-3 font-mono text-xs file:mr-4 file:underline"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void read(f);
          }}
        />
      </label>
      {error && (
        <p className="my-3 border-l-2 border-signal pl-3" role="alert">
          {error}
        </p>
      )}
      {report && (
        <div className="mt-5 max-w-3xl border border-ink bg-card p-5">
          <h3 className="text-xl font-bold">Imported evidence · {report.kind}</h3>
          <p className="my-3 font-mono text-xs wrap-anywhere">
            A · {report.elf_a}
            <br />B · {report.elf_b}
          </p>
          <dl className="divide-y divide-rule text-sm">
            {[
              ["A and B agree", report.ab_match + " / " + report.transactions],
              ["Known gaps", report.ab_known_gap],
              ["Other disagreements", report.transactions - report.ab_match - report.ab_known_gap],
              ["A matches chain outcome", report.fidelity + " / " + report.transactions],
              ["Lamport matches", report.lamports + " / " + report.transactions],
              [
                "Token balances",
                report.token_programs === "stub"
                  ? "Stubbed"
                  : report.token_checked
                    ? report.token_balances + " / " + report.token_checked
                    : "No balance checks",
              ],
              ["Earlier versions", report.earlier],
              ["Skipped records", report.skipped_missing + report.skipped_deployment],
              ["Stubbed programs", report.stubs.length],
              ["Variant differences", report.variant_divergences],
            ].map(([label, v]) => (
              <div key={label} className="flex justify-between gap-3 py-2">
                <dt>{label}</dt>
                <dd className="font-mono">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
