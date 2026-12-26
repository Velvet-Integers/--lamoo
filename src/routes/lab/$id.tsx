import { createFileRoute, Link } from "@tanstack/react-router";
import { ReleaseView } from "@/components/lab/ReleasePanel";
import { Workbench } from "@/components/lab/Workbench";
import { useHydrated, useLab } from "@/lib/lab/store";

export const Route = createFileRoute("/lab/$id")({
  head: () => ({
    meta: [
      { title: "Agent · ???" },
      {
        name: "description",
        content:
          "Try three working interfaces for your task, compare them with real measurements and evolve the winner.",
      },
      { property: "og:title", content: "Agent · ???" },
      {
        property: "og:description",
        content: "Three working interfaces for one task. Compare and evolve.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LabPage,
});

function LabPage() {
  const { id } = Route.useParams();
  const hydrated = useHydrated();
  const project = useLab().projects[id];
  if (!hydrated) return <main className="min-h-[60vh]" aria-busy="true" />;
  if (!project) {
    return (
      <main className="mx-auto max-w-[1500px] px-4 py-24 sm:px-8">
        <h1 className="display-type text-6xl">Not in this browser.</h1>
        <p className="mt-4 max-w-[52ch] text-muted-foreground">
          This agent is not saved here. It may live in another browser, or it was deleted. Sign in
          to sync your work, or start a new one.
        </p>
        <div className="mt-6 flex gap-2">
          <Link to="/" className="btn-ink">
            New run
          </Link>
          <Link to="/work" className="btn-line">
            My work
          </Link>
        </div>
      </main>
    );
  }
  if (project.release) return <ReleaseView key={project.id} project={project} />;
  return <Workbench key={project.id} project={project} />;
}
