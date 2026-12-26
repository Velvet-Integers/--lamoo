import { useState } from "react";
import { pasteEvidence } from "@/lib/lab/engine";
import { pickFile, readImport } from "@/lib/lab/files";
import { useUser } from "@/lib/lab/cloud";
import { LIMITS, truncationNote, type Dataset, type Evidence } from "@/lib/lab/types";
import { checkUrlShape, fmtDate } from "@/lib/lab/url";
import { Label } from "./Wordmark";

type Props = {
  source?: Evidence | undefined;
  dataset?: Dataset | undefined;
  pendingUrl?: string | undefined;
  disabled?: boolean;
  onChange: (next: {
    source?: Evidence | null;
    dataset?: Dataset | null;
    pendingUrl?: string | null;
  }) => void;
};

/** Shows exactly what was captured, from where and when, and lets the person replace it. */
export function SourcePanel({ source, dataset, pendingUrl, disabled, onChange }: Props) {
  const [mode, setMode] = useState<"none" | "url" | "paste">("none");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const { user } = useUser();

  const addFile = async () => {
    setError("");
    const f = await pickFile(".csv,.tsv,.json,.txt,.md");
    if (!f) return;
    try {
      const got = await readImport(f);
      if (got.kind === "dataset") onChange({ dataset: got.dataset });
      else if (got.kind === "text") onChange({ source: got.evidence, pendingUrl: null });
      else setError("That is an exported agent or experiment. Import it from My work instead.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "This file could not be read.");
    }
  };

  return (
    <section aria-label="Source and data" className="border border-ink bg-card">
      <header className="flex items-center justify-between border-b border-ink px-4 py-2.5">
        <Label>Evidence</Label>
        <Label className="text-muted-foreground">
          {source || dataset ? "captured" : pendingUrl ? "waiting" : "none"}
        </Label>
      </header>
      <div className="space-y-4 p-4 text-sm">
        {source && (
          <div>
            <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1.5 font-mono text-xs">
              <dt className="text-muted-foreground">Source</dt>
              <dd className="min-w-0 break-all">
                {source.kind === "url" ? (
                  <a
                    href={source.finalUrl ?? source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2"
                  >
                    {source.finalUrl ?? source.url}
                  </a>
                ) : source.kind === "file" ? (
                  `file ${source.title}`
                ) : (
                  "pasted by you"
                )}
              </dd>
              <dt className="text-muted-foreground">
                {source.kind === "url" ? "Fetched" : "Added"}
              </dt>
              <dd>{fmtDate(source.fetchedAt)}</dd>
              <dt className="text-muted-foreground">Scope</dt>
              <dd>{source.scope}</dd>
              <dt className="text-muted-foreground">Captured</dt>
              <dd>
                {source.headings.length} headings, {source.links.length} links,{" "}
                {source.text.length.toLocaleString()} characters
                {source.truncated ? " (cut at the size limit)" : ""}
              </dd>
            </dl>
            <details className="mt-3 border-t border-rule pt-2">
              <summary className="label-mono cursor-pointer py-1">Read what was captured</summary>
              {source.title && source.kind === "url" && (
                <p className="mt-2 font-semibold">{source.title}</p>
              )}
              {source.headings.length > 0 && (
                <ul className="mt-2 list-inside list-disc text-xs">
                  {source.headings.slice(0, 30).map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              )}
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words border border-rule bg-background p-2 font-mono text-[11px] leading-4">
                {source.text.slice(0, 4000)}
                {source.text.length > 4000 ? "\n[more captured text not shown here]" : ""}
              </pre>
              <p className="mt-2 text-xs text-muted-foreground">
                Captured content is treated as untrusted data. It is never run, and it says nothing
                about live availability or prices beyond the moment it was read.
              </p>
            </details>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ source: null })}
              className="label-mono mt-2 text-signal underline underline-offset-4 disabled:opacity-40"
            >
              Remove source
            </button>
          </div>
        )}
        {!source && pendingUrl && (
          <p className="font-mono text-xs">
            <span className="text-muted-foreground">Will read </span>
            <span className="break-all">{pendingUrl}</span>{" "}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ pendingUrl: null })}
              className="text-signal underline underline-offset-2 disabled:opacity-40"
            >
              remove
            </button>
          </p>
        )}
        {dataset && (
          <div className={source ? "border-t border-rule pt-4" : ""}>
            <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1.5 font-mono text-xs">
              <dt className="text-muted-foreground">Dataset</dt>
              <dd className="break-all">{dataset.name}</dd>
              <dt className="text-muted-foreground">Size</dt>
              <dd>
                {dataset.rows.length} rows, {dataset.columns.length} columns
                {dataset.truncated && (
                  <span className="block text-signal">
                    Not everything fit: {truncationNote(dataset)}.
                  </span>
                )}
              </dd>
              <dt className="text-muted-foreground">Columns</dt>
              <dd className="break-words">{dataset.columns.join(", ")}</dd>
              <dt className="text-muted-foreground">Privacy</dt>
              <dd>
                {user
                  ? "You are signed in, so the whole file is saved to your private account storage."
                  : "Guest mode: the file stays in this browser."}{" "}
                A run sends only the column names and the first 8 rows to the AI service. Local mode
                sends nothing.
              </dd>
            </dl>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ dataset: null })}
              className="label-mono mt-2 text-signal underline underline-offset-4 disabled:opacity-40"
            >
              Remove dataset
            </button>
          </div>
        )}
        {!source && !dataset && !pendingUrl && (
          <p className="text-muted-foreground">
            No source yet. The lab will work from your description alone and leave every input empty
            for you to fill.
          </p>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-rule pt-3">
          {!source && (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setMode(mode === "url" ? "none" : "url")}
                className="label-mono underline-offset-4 hover:underline disabled:opacity-40"
              >
                + URL
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setMode(mode === "paste" ? "none" : "paste")}
                className="label-mono underline-offset-4 hover:underline disabled:opacity-40"
              >
                + Paste text
              </button>
            </>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => void addFile()}
            className="label-mono underline-offset-4 hover:underline disabled:opacity-40"
          >
            + {dataset ? "Replace file" : "File"}
          </button>
        </div>
        {mode === "url" && !source && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const problem = checkUrlShape(url);
              if (problem) return setError(problem);
              setError("");
              onChange({ pendingUrl: url.trim() });
              setMode("none");
              setUrl("");
            }}
          >
            <input
              className="field-line"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
              aria-label="Public https address"
              autoFocus
            />
            <button className="btn-ink shrink-0">Attach</button>
          </form>
        )}
        {mode === "paste" && !source && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return setError("Paste some text first.");
              setError("");
              onChange({ source: pasteEvidence(text), pendingUrl: null });
              setMode("none");
              setText("");
            }}
          >
            <textarea
              className="field-line"
              rows={5}
              maxLength={LIMITS.paste}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="paste the page text"
              aria-label="Pasted page text"
              autoFocus
            />
            <button className="btn-ink">Use this text</button>
          </form>
        )}
        {error && (
          <p role="alert" className="font-mono text-xs text-signal">
            ! {error}
          </p>
        )}
      </div>
    </section>
  );
}
