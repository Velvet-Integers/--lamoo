import { useMemo, useRef, useState } from "react";
import type { Evidence } from "@/lib/lab/types";
import { fmtDate } from "@/lib/lab/url";
import { Label } from "./Wordmark";

import { ORIGINAL_SCOPE, outlineOf, safeLinks } from "@/lib/lab/original";

function Marked({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  const low = text.toLowerCase();
  let i = 0;
  for (let n = 0; n < 200; n++) {
    const j = low.indexOf(q, i);
    if (j < 0) break;
    parts.push(
      text.slice(i, j),
      <mark key={j} className="bg-signal/25 text-ink">
        {text.slice(j, j + q.length)}
      </mark>,
    );
    i = j + q.length;
  }
  parts.push(text.slice(i));
  return <>{parts}</>;
}

/**
 * A reading copy of the captured page, rebuilt from its saved title, headings, text and links.
 * Everything is rendered as plain text by this app; nothing from the site is loaded or run.
 */
export function OriginalView({ source }: { source: Evidence }) {
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const { blocks, at, missing } = useMemo(() => outlineOf(source), [source]);
  const links = useMemo(() => safeLinks(source.links), [source.links]);
  const q = query.trim().toLowerCase();
  const shown = blocks.map((b, i) => ({ b, i })).filter((x) => !q || x.b.toLowerCase().includes(q));
  const shownLinks = links.filter(
    (l) => !q || l.text.toLowerCase().includes(q) || l.href.toLowerCase().includes(q),
  );
  const url = source.finalUrl ?? source.url ?? "";
  const jump = (i: number) => {
    setQuery("");
    requestAnimationFrame(() => {
      const el = box.current?.querySelector<HTMLElement>(`[data-block="${i}"]`);
      el?.scrollIntoView({ block: "start" });
      el?.focus({ preventScroll: true });
    });
  };
  const found = [...at.entries()].sort((a, b) => a[0] - b[0]);

  return (
    <section aria-label="Original page, reading copy" className="border border-ink bg-card">
      <header className="border-b border-ink p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label className="text-signal">Original · reading copy</Label>
          <Label className="text-muted-foreground">{ORIGINAL_SCOPE}</Label>
        </div>
        <h2 className="display-type mt-3 text-3xl sm:text-4xl">
          {source.title || "Untitled page"}
        </h2>
        {source.description && (
          <p className="mt-2 max-w-[70ch] text-sm text-ink/80">{source.description}</p>
        )}
        <dl className="mt-3 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono text-xs">
          <dt className="text-muted-foreground">Source</dt>
          <dd className="break-all">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="underline underline-offset-2"
            >
              {url}
            </a>
          </dd>
          <dt className="text-muted-foreground">Captured</dt>
          <dd>
            {fmtDate(source.fetchedAt)}
            {source.truncated ? " (cut at the size limit)" : ""}
          </dd>
        </dl>
        <p className="mt-3 max-w-[78ch] text-xs text-muted-foreground">
          Rebuilt here from the captured text. It is not the live page and not its layout, and it
          does not show what the page says now. No scripts, forms, images or embeds from the site
          are loaded.
        </p>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="search the captured text and links"
          aria-label="Search the captured page"
          className="field-line mt-3"
        />
        {q && (
          <p role="status" className="mt-2 font-mono text-xs">
            {shown.length} of {blocks.length} text blocks and {shownLinks.length} of {links.length}{" "}
            links contain "{query.trim()}"
          </p>
        )}
      </header>
      <div className="grid lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav
          aria-label="Captured headings"
          className="border-b border-rule p-4 lg:border-b-0 lg:border-r"
        >
          <Label>Jump to a heading</Label>
          {found.length === 0 && missing.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">No headings were captured.</p>
          ) : (
            <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-sm lg:max-h-[520px]">
              {found.map(([i, hi]) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => jump(i)}
                    className="text-left underline-offset-4 hover:text-signal hover:underline"
                  >
                    {source.headings[hi]}
                  </button>
                </li>
              ))}
              {missing.map((h, i) => (
                <li
                  key={`m${i}`}
                  className="text-muted-foreground"
                  title="This heading was captured but its place in the text was not."
                >
                  {h}
                </li>
              ))}
            </ul>
          )}
        </nav>
        <div
          ref={box}
          className="max-h-[640px] overflow-auto p-4 sm:p-6"
          tabIndex={0}
          aria-label="Captured text"
        >
          {shown.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {blocks.length ? "No captured text matches." : "No readable text was captured."}
            </p>
          )}
          {shown.map(({ b, i }) =>
            at.has(i) ? (
              <h3
                key={i}
                data-block={i}
                tabIndex={-1}
                className="mt-6 scroll-mt-4 text-xl font-bold tracking-tight first:mt-0"
              >
                <Marked text={b} q={q} />
              </h3>
            ) : (
              <p
                key={i}
                data-block={i}
                className="mt-2 max-w-[72ch] break-words text-[15px] leading-relaxed"
              >
                <Marked text={b} q={q} />
              </p>
            ),
          )}
          {links.length > 0 && (
            <>
              <h3 className="label-mono mt-8 border-t border-rule pt-4">
                Captured links ({shownLinks.length})
              </h3>
              <ul className="mt-2 space-y-1 text-sm">
                {shownLinks.map((l, i) => (
                  <li key={i} className="break-words">
                    <a
                      href={l.href}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="underline underline-offset-2 hover:text-signal"
                    >
                      <Marked text={l.text} q={q} />
                    </a>
                    <span className="ml-2 break-all font-mono text-[11px] text-muted-foreground">
                      {l.href}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">
                Links open the real site in a new tab.
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
