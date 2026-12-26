import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { shareProject, unshareProject, useUser } from "@/lib/lab/cloud";
import { download, slug } from "@/lib/lab/csv";
import { buildRelease, releaseHtml, releasePreview } from "@/lib/lab/evolve";
import { bindRows } from "@/lib/lab/normalize";
import { deleteProject, logEvent, putProject, updateProject, useLab } from "@/lib/lab/store";
import { VARIANT_LETTERS, type Project } from "@/lib/lab/types";
import { fmtDate } from "@/lib/lab/url";
import { SandboxFrame } from "./SandboxFrame";
import { Label, Mark } from "./Wordmark";

const RETRACT =
  "Revoking a link stops new visits. It does not retract files already downloaded or copies people saved.";

/** Asks what the release should carry, shows exactly what that is, then makes the file. */
export function ReleasePanel({ p, onClose }: { p: Project; onClose: () => void }) {
  const [author, setAuthor] = useState("");
  const [licence, setLicence] = useState("");
  const [includeData, setIncludeData] = useState(false);
  const [error, setError] = useState("");
  const w = p.winner;
  if (!w) return null;
  const pre = releasePreview(p, w.revisionId, w.variant);
  const version = (p.releases ?? 0) + 1;
  const hasData = pre.fileRows > 0 || pre.sourceRows > 0 || pre.edits;

  const release = () => {
    try {
      const out = buildRelease(p, { author, licence, includeData: includeData && hasData });
      putProject(out.record);
      updateProject(p.id, (x) => ({ ...x, releases: version }));
      logEvent(p.id, {
        label: `Winner released as v${version}`,
        detail: `${out.fileSpec.title}, by ${author.trim()}, ${out.record.release?.includesData ? "with your data" : "blank data"}`,
      });
      download(`${slug(out.fileSpec.title)}-v${version}.html`, out.html, "text/html");
      toast(`Release v${version} downloaded. It is listed in My work.`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The release could not be made.");
    }
  };

  return (
    <form
      aria-label="Release winner"
      className="mt-4 border border-ink bg-card text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        release();
      }}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink px-4 py-2.5">
        <Label>Release winner {VARIANT_LETTERS[w.variant]}</Label>
        <span className="font-mono text-xs">
          v{version} · {pre.title}
        </span>
      </header>
      <div className="grid gap-4 p-4 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block">
            <span className="label-mono">Author credit</span>
            <input
              className="field-line mt-1"
              required
              maxLength={120}
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="name shown in the file"
            />
          </label>
          <label className="block">
            <span className="label-mono">Usage or licence text (optional)</span>
            <textarea
              className="field-line mt-1"
              rows={3}
              maxLength={2000}
              value={licence}
              onChange={(e) => setLicence(e.target.value)}
              placeholder="your own terms, shown as written"
            />
          </label>
        </div>
        <div>
          <Label className="text-muted-foreground">What this release contains</Label>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>
              Only this one interface as a working file that runs offline, with its version, date,
              your credit and your text.
            </li>
            <li>
              Its structure: field names, labels, formulas
              {pre.choiceLists
                ? ` and ${pre.choiceLists} choice ${pre.choiceLists === 1 ? "list" : "lists"}, which can repeat words from your data`
                : ""}
              .
            </li>
            <li>
              Not included: your task, memory, source capture, event log, scores, timings and every
              other version.
            </li>
            <li data-testid="release-data">
              {includeData && hasData
                ? `Included because you chose it: ${[pre.fileRows ? `all ${pre.fileRows} rows and ${pre.columns} columns of ${pre.fileName}` : "", pre.sourceRows ? `${pre.sourceRows} rows copied from the captured source` : "", pre.edits ? "the edits and entries you made inside this interface" : ""].filter(Boolean).join("; ")}.`
                : "Data: none. Every input starts blank."}
            </li>
          </ul>
          {hasData && (
            <label className="mt-3 flex items-start gap-2 border border-signal p-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-ink"
                checked={includeData}
                onChange={(e) => setIncludeData(e.target.checked)}
              />
              <span>
                Include my data:{" "}
                {[
                  pre.fileRows ? `${pre.fileRows} rows of ${pre.fileName}` : "",
                  pre.sourceRows ? `${pre.sourceRows} captured rows` : "",
                  pre.edits ? "my edits" : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
                . Anyone who gets the file or link can read it.
              </span>
            </label>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="px-4 pb-2 font-mono text-xs text-signal">
          ! {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-rule p-2">
        <button type="submit" className="btn-ink">
          Release and download v{version}
        </button>
        <button type="button" className="btn-line" onClick={onClose}>
          Cancel
        </button>
        <span className="font-mono text-[11px] text-muted-foreground">
          Nothing is published or listed anywhere. A private link can be added afterwards from the
          release in My work.
        </span>
      </div>
    </form>
  );
}

/** The page for one release: the approved interface alone, its file and its optional link. */
export function ReleaseView({ project: p }: { project: Project }) {
  const navigate = useNavigate();
  const { user } = useUser();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const lab = useLab();
  const r = p.release;
  const rev = p.revisions[0];
  const stored = rev?.specs[0];
  if (!r || !rev || !stored) return null;
  const spec = bindRows(stored, p.dataset);
  const url =
    p.shareToken && typeof window !== "undefined"
      ? `${window.location.origin}/shared/${p.shareToken}`
      : "";
  const link = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) await shareProject(p.id);
      else await unshareProject(p.id);
      setAsk(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The link could not be changed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-24 pt-8 sm:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Mark />
        <Label>Release v{r.version}</Label>
        <Label className="text-muted-foreground">
          by {r.author} · {fmtDate(r.at)} · {r.includesData ? "includes data" : "blank data"}
        </Label>
      </div>
      <h1 className="display-type mt-3 text-4xl sm:text-6xl">{spec.title}</h1>
      <p className="mt-3 max-w-[70ch] text-sm text-muted-foreground">
        The approved winner of{" "}
        {lab.projects[r.of]
          ? `"${lab.projects[r.of]?.name}"`
          : "an agent that is no longer in this browser"}
        , on its own. That name is not part of the release. It holds no task, memory, source, log or
        other versions.
        {r.includesData
          ? " It includes the data you chose to include."
          : " Every input starts blank."}
      </p>
      {r.licence && (
        <p className="mt-3 max-w-[70ch] whitespace-pre-wrap border-l-2 border-ink pl-3 font-mono text-xs">
          {r.licence}
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-ink"
          onClick={() =>
            download(`${slug(spec.title)}-v${r.version}.html`, releaseHtml(p), "text/html")
          }
        >
          Download HTML
        </button>
        {p.shareToken ? (
          <button
            type="button"
            className="btn-line"
            disabled={busy}
            onClick={() => void link(false)}
          >
            Revoke release link
          </button>
        ) : user ? (
          <button
            type="button"
            className="btn-line"
            aria-expanded={ask}
            onClick={() => setAsk((v) => !v)}
          >
            Create release link
          </button>
        ) : (
          <Link to="/auth" className="btn-line">
            Sign in to create a link
          </Link>
        )}
        {lab.projects[r.of] && (
          <Link to="/lab/$id" params={{ id: r.of }} className="btn-line">
            Open the agent
          </Link>
        )}
        {confirm ? (
          <>
            <button
              type="button"
              className="btn-ink !border-signal !bg-signal"
              onClick={() => {
                deleteProject(p.id);
                void navigate({ to: "/work" });
              }}
            >
              Confirm delete
            </button>
            <button type="button" className="btn-line" onClick={() => setConfirm(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className="btn-line" onClick={() => setConfirm(true)}>
            Delete release
          </button>
        )}
      </div>
      {ask && !p.shareToken && (
        <section
          aria-label="Before you create a link"
          className="mt-4 max-w-[70ch] border border-signal bg-card p-4 text-sm"
        >
          <Label className="text-signal">The link is off until you turn it on</Label>
          <p className="mt-2">
            Anyone who has the link can open this one interface without signing in
            {r.includesData ? ", including the data you chose to include" : ", with blank data"}. It
            is not listed anywhere. {RETRACT}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-ink"
              disabled={busy}
              onClick={() => void link(true)}
            >
              Create link
            </button>
            <button type="button" className="btn-line" onClick={() => setAsk(false)}>
              Keep it private
            </button>
          </div>
        </section>
      )}
      {url && (
        <p className="mt-3 flex flex-wrap items-center gap-3 font-mono text-xs">
          <span className="text-muted-foreground">Release link:</span>
          <a className="break-all underline underline-offset-2" href={url}>
            {url}
          </a>
          <button
            type="button"
            className="label-mono underline underline-offset-4"
            onClick={() =>
              void navigator.clipboard.writeText(url).then(
                () => toast("Link copied"),
                () => toast.error("Copy failed. Select the link instead."),
              )
            }
          >
            Copy
          </button>
          <span className="basis-full text-muted-foreground">{RETRACT}</span>
        </p>
      )}
      <div className="mt-6">
        <SandboxFrame
          spec={spec}
          initialState={p.states[`${rev.id}:0`]}
          title={`Release v${r.version}: ${spec.title}`}
        />
      </div>
      <p className="mt-3 font-mono text-xs text-muted-foreground">
        Changes you make in this preview are not saved into the release.
      </p>
    </main>
  );
}
