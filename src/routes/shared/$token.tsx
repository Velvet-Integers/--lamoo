import { cloudEnabled } from "@/lib/lab/features";
import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { SandboxFrame } from "@/components/lab/SandboxFrame";
import { Label, Mark } from "@/components/lab/Wordmark";
import { fetchShared } from "@/lib/lab/cloud";
import { bindRows } from "@/lib/lab/normalize";
import { putProject } from "@/lib/lab/store";
import { PATTERN_LABEL, uid, VARIANT_LETTERS, type Project } from "@/lib/lab/types";
import { fmtDate } from "@/lib/lab/url";

export const Route = createFileRoute("/shared/$token")({
  head: () => ({
    meta: [
      { title: "Shared agent · ???" },
      {
        name: "description",
        content: "A read-only copy of an agent shared from the ??? software lab.",
      },
      { property: "og:title", content: "Shared agent · ???" },
      {
        property: "og:description",
        content: "A read-only copy of an agent shared from the ??? software lab.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Shared,
});

function Shared() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const [tab, setTab] = useState(0);
  const {
    data: p,
    isPending,
    error,
  } = useQuery({
    queryKey: ["shared", token],
    queryFn: () => (cloudEnabled ? fetchShared(token) : Promise.resolve(null)),
    retry: false,
  });
  const rev =
    p?.revisions.find((r) => r.id === (p.winner?.revisionId ?? p.currentRevision)) ??
    p?.revisions[p.revisions.length - 1];
  const specs = useMemo(
    () => (rev && p ? rev.specs.map((s) => bindRows(s, p.dataset)) : []),
    [rev, p],
  );

  if (isPending)
    return (
      <main className="min-h-[60vh] px-8 py-24 font-mono text-sm" aria-busy="true">
        Loading the shared agent
      </main>
    );
  if (error || !p) {
    return (
      <main className="mx-auto max-w-[1500px] px-4 py-24 sm:px-8">
        <h1 className="display-type text-6xl">Link not active.</h1>
        <p className="mt-4 max-w-[52ch] text-muted-foreground">
          This share link does not exist or its owner revoked it.
        </p>
        <Link to="/" className="btn-ink mt-6">
          Go to the lab
        </Link>
      </main>
    );
  }

  const fork = () => {
    const now = new Date().toISOString();
    const copy: Project = {
      ...structuredClone(p),
      id: uid(),
      name: `${p.name} (copy)`,
      createdAt: now,
      updatedAt: now,
      paused: false,
      measures: {},
      events: [{ at: now, label: `Copied from a shared link` }],
    };
    delete copy.shareToken;
    delete copy.forkOf;
    delete copy.budget;
    delete copy.releases;
    delete copy.release;
    putProject(copy);
    void navigate({ to: "/lab/$id", params: { id: copy.id } });
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-24 pt-10 sm:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Mark />
        <Label>{p.release ? `Release v${p.release.version}` : "Shared agent, read only"}</Label>
        <Label className="text-muted-foreground">
          {p.release
            ? `by ${p.release.author} · ${fmtDate(p.release.at)} · ${p.release.includesData ? "includes the author's data" : "starts with blank data"}`
            : `snapshot of ${fmtDate(p.updatedAt)}`}
        </Label>
      </div>
      <h1 className="display-type mt-4 text-4xl sm:text-6xl">
        {p.release ? (specs[0]?.title ?? p.name) : p.name}
      </h1>
      {p.release?.licence && (
        <p className="mt-4 max-w-[70ch] whitespace-pre-wrap border-l-2 border-ink pl-3 font-mono text-xs">
          {p.release.licence}
        </p>
      )}
      {p.task && <p className="mt-4 max-w-[70ch] text-lg text-ink/80">{p.task}</p>}
      {p.source && (
        <p className="mt-3 font-mono text-xs text-muted-foreground">
          Source: {p.source.kind === "url" ? (p.source.finalUrl ?? p.source.url) : p.source.kind},
          captured {fmtDate(p.source.fetchedAt)}
        </p>
      )}
      <div className="mt-5 flex gap-2">
        <button type="button" className="btn-ink" onClick={fork}>
          Copy into my work
        </button>
      </div>
      {specs.length === 0 ? (
        <p className="mt-10 border border-dashed border-ink p-8 text-muted-foreground">
          This agent had not been run when it was shared.
        </p>
      ) : (
        <>
          <div role="tablist" aria-label="Interfaces" className="mt-8 flex border-b border-ink">
            {specs.map((s, i) => (
              <button
                key={i}
                role="tab"
                type="button"
                aria-selected={tab === i}
                onClick={() => setTab(i)}
                className={`-mb-px flex items-baseline gap-2 border border-b-0 px-4 py-2.5 ${tab === i ? "border-ink bg-card" : "border-transparent text-muted-foreground"}`}
              >
                <span className="display-type text-2xl">{VARIANT_LETTERS[i]}</span>
                <span className="label-mono hidden sm:inline">{PATTERN_LABEL[s.pattern]}</span>
                {!p.release && p.winner?.revisionId === rev?.id && p.winner?.variant === i && (
                  <span className="label-mono text-signal">winner</span>
                )}
              </button>
            ))}
          </div>
          {specs.map((s, i) => (
            <div key={i} className={tab === i ? "pt-4" : "hidden"}>
              <SandboxFrame
                spec={s}
                initialState={p.states[`${rev?.id}:${i}`]}
                title={`Interface ${VARIANT_LETTERS[i]}: ${s.title}`}
              />
            </div>
          ))}
          <p className="mt-3 font-mono text-xs text-muted-foreground">
            You can use these interfaces here. Changes are not saved unless you copy the agent into
            your own work.
          </p>
        </>
      )}
    </main>
  );
}
