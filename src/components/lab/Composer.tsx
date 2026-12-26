import { firstRun, aiEnabled } from "@/lib/lab/features";
import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { startRun } from "@/lib/lab/engine";
import { pasteEvidence } from "@/lib/lab/engine";
import { ACCEPT, readImport, saveImported, type Imported } from "@/lib/lab/files";
import { createProject } from "@/lib/lab/store";
import { truncationNote, LIMITS } from "@/lib/lab/types";
import { checkUrlShape } from "@/lib/lab/url";
import { Arrow } from "./Wordmark";

/** The inline command composer. Creates an agent from a task, a URL, pasted text or a file and runs it. */
export function Composer() {
  const navigate = useNavigate();
  const [goal, setGoal] = useState("");
  const [panel, setPanel] = useState<"none" | "url" | "paste">("none");
  const [url, setUrl] = useState("");
  const [paste, setPaste] = useState("");
  const [file, setFile] = useState<{
    name: string;
    data: Exclude<Imported, { kind: "project" } | { kind: "experiment" }>;
  } | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (f: File | undefined) => {
    setError("");
    if (!f) return;
    try {
      const got = await readImport(f);
      if (got.kind === "project") {
        saveImported(got);
        return void navigate({ to: "/lab/$id", params: { id: got.project.id } });
      }
      if (got.kind === "experiment") {
        saveImported(got);
        return void navigate({ to: "/enterprise/$id", params: { id: got.experiment.id } });
      }
      setFile({ name: f.name, data: got });
    } catch (e) {
      setError(e instanceof Error ? e.message : "This file could not be read.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const task = goal.trim();
    const link = panel === "url" ? url.trim() : "";
    const text = panel === "paste" ? paste.trim() : "";
    if (!task && !link && !text && !file)
      return setError("Say what you are trying to do, or attach a page or a file.");
    if (link) {
      const problem = checkUrlShape(link);
      if (problem) return setError(problem);
    }
    if (text.length > LIMITS.paste)
      return setError(`Pasted text is limited to ${LIMITS.paste.toLocaleString()} characters.`);
    const source = text
      ? pasteEvidence(text)
      : file?.data.kind === "text"
        ? file.data.evidence
        : undefined;
    const p = createProject({
      task,
      ...(link && !source ? { url: link } : {}),
      ...(source ? { source } : {}),
      ...(file?.data.kind === "dataset" ? { dataset: file.data.dataset } : {}),
    });
    void startRun(p.id, { kind: firstRun });
    void navigate({ to: "/lab/$id", params: { id: p.id } });
  };

  const toggle = (which: "url" | "paste") => setPanel((p) => (p === which ? "none" : which));

  return (
    <form onSubmit={submit} className="w-full max-w-[640px]" aria-label="Start a run">
      <div className="border border-ink bg-card shadow-(--shadow-sheet)">
        <div className="flex items-stretch">
          <label
            htmlFor="goal"
            className="flex items-center pl-4 font-mono text-lg text-signal"
            aria-hidden="true"
          >
            &gt;
          </label>
          <input
            id="goal"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            maxLength={LIMITS.task}
            autoComplete="off"
            aria-label="What are you trying to do?"
            placeholder="what are you trying to do?"
            className="min-w-0 flex-1 bg-transparent px-3 py-4 font-mono text-[15px] text-ink outline-hidden placeholder:text-muted-foreground"
          />
          <button type="submit" className="btn-ink m-1.5 !px-4 !text-[13px] font-semibold">
            {aiEnabled ? "Run" : "Run locally"} <Arrow />
          </button>
        </div>
        {panel === "url" && (
          <div className="flex items-center gap-3 border-t border-rule px-4 py-2.5">
            <span className="label-mono shrink-0 text-muted-foreground">URL</span>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              type="url"
              inputMode="url"
              autoFocus
              aria-label="Public https address"
              placeholder="https://a-public-page.example"
              className="min-w-0 flex-1 bg-transparent font-mono text-[13px] outline-hidden placeholder:text-muted-foreground"
            />
          </div>
        )}
        {panel === "paste" && (
          <div className="border-t border-rule px-4 py-2.5">
            <textarea
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              rows={4}
              autoFocus
              maxLength={LIMITS.paste}
              aria-label="Pasted page text"
              placeholder="paste the text of the page or process here"
              className="block w-full resize-y bg-transparent font-mono text-[13px] outline-hidden placeholder:text-muted-foreground"
            />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule px-4 py-2.5">
          <button
            type="button"
            onClick={() => toggle("url")}
            aria-expanded={panel === "url"}
            className={`label-mono underline-offset-4 hover:underline ${panel === "url" ? "text-signal" : ""}`}
          >
            + Attach URL
          </button>
          <button
            type="button"
            onClick={() => toggle("paste")}
            aria-expanded={panel === "paste"}
            className={`label-mono underline-offset-4 hover:underline ${panel === "paste" ? "text-signal" : ""}`}
          >
            + Paste text
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="label-mono underline-offset-4 hover:underline"
          >
            + Import file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-label="Import a CSV, JSON or text file"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          {file && (
            <span className="label-mono ml-auto flex min-w-0 items-center gap-2 text-sage-deep">
              <span className="truncate normal-case tracking-normal">
                {file.name}
                {file.data.kind === "dataset"
                  ? `, ${file.data.dataset.rows.length} rows, ${file.data.dataset.columns.length} columns${file.data.dataset.truncated ? `. Not everything fit: ${truncationNote(file.data.dataset)}` : ""}`
                  : ""}
              </span>
              <button
                type="button"
                onClick={() => setFile(null)}
                aria-label={`Remove ${file.name}`}
                className="text-ink hover:text-signal"
              >
                ×
              </button>
            </span>
          )}
        </div>
      </div>
      <p
        role="alert"
        className={`mt-2 min-h-5 font-mono text-xs text-signal ${error ? "" : "invisible"}`}
      >
        {error ? `! ${error}` : "."}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        {aiEnabled
          ? "AI receives your goal, captured text and a sample of any dataset."
          : "Local mode uses fixed layouts. Import a CSV or JSON file to work with your own data."}
      </p>
    </form>
  );
}
