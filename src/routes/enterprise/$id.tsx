import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ExperimentView } from "@/components/lab/ExperimentView";
import { fetchExperiment, useUser } from "@/lib/lab/cloud";
import { useHydrated, useLab } from "@/lib/lab/store";

export const Route = createFileRoute("/enterprise/$id")({
  head: () => ({
    meta: [
      { title: "Experiment · ???" },
      {
        name: "description",
        content:
          "A private challenger experiment: baseline against alternatives with recorded trials and reviews.",
      },
      { property: "og:title", content: "Experiment · ???" },
      {
        property: "og:description",
        content: "Baseline against alternatives with recorded trials and reviews.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ExperimentPage,
});

function ExperimentPage() {
  const { id } = Route.useParams();
  const hydrated = useHydrated();
  const local = useLab().experiments[id];
  const { user, ready } = useUser();
  const remote = useQuery({
    queryKey: ["experiment", id, user?.id],
    queryFn: () => fetchExperiment(id),
    enabled: hydrated && !local && Boolean(user),
  });

  if (!hydrated || !ready) return <main className="min-h-[60vh]" aria-busy="true" />;
  if (local) return <ExperimentView key={id} experiment={local} mode="owner" />;
  if (user && remote.isPending)
    return (
      <main className="min-h-[60vh] px-8 py-24 font-mono text-sm" aria-busy="true">
        Loading the experiment
      </main>
    );
  if (remote.data)
    return (
      <ExperimentView
        key={id}
        experiment={remote.data.experiment}
        mode={remote.data.role === "owner" ? "owner-remote" : "member"}
        observer={remote.data.role === "observer"}
      />
    );
  return (
    <main className="mx-auto max-w-[1500px] px-4 py-24 sm:px-8">
      <h1 className="display-type text-6xl">No access.</h1>
      <p className="mt-4 max-w-[52ch] text-muted-foreground">
        This experiment is not in this browser
        {user
          ? " and your account has no access to it. The invite may have been revoked."
          : ". If a teammate invited you, sign in with the wallet you joined with."}
      </p>
      <div className="mt-6 flex gap-2">
        {!user && (
          <Link to="/auth" className="btn-ink">
            Connect wallet
          </Link>
        )}
        <Link to="/enterprise" className="btn-line">
          All experiments
        </Link>
      </div>
    </main>
  );
}
