import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Label, Mark } from "@/components/lab/Wordmark";
import { shortAddress } from "@/lib/lab/account/siws";
import { joinExperiment, useUser } from "@/lib/lab/cloud";

export const Route = createFileRoute("/join/$token")({
  head: () => ({
    meta: [
      { title: "Join an experiment · ???" },
      {
        name: "description",
        content: "Accept an invitation to a private team experiment in the ??? challenger lab.",
      },
      { property: "og:title", content: "Join an experiment · ???" },
      { property: "og:description", content: "Accept an invitation to a private team experiment." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Join,
});

function Join() {
  const { token } = Route.useParams();
  const { user, ready } = useUser();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const id = await joinExperiment(token, name.trim());
      void navigate({ to: "/enterprise/$id", params: { id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Joining failed.");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 pb-24 pt-12 sm:px-8">
      <div className="flex items-center gap-3">
        <Mark />
        <Label>Team invitation</Label>
      </div>
      <h1 className="display-type mt-6 text-[14vw] sm:text-8xl">Join the experiment</h1>
      <p className="mt-5 max-w-[52ch] text-lg text-ink/80">
        You were invited to a private experiment. Joining lets you try its versions and record your
        own trial results and reviews. The owner can remove access at any time.
      </p>
      {!ready ? null : !user ? (
        <Link
          to="/auth"
          className="btn-ink mt-8"
          onClick={() => window.sessionStorage.setItem("qqq.return", `/join/${token}`)}
        >
          Connect wallet to join
        </Link>
      ) : (
        <form onSubmit={(e) => void join(e)} className="mt-8 max-w-md space-y-3">
          <label className="block">
            <Label>Name shown to the team</Label>
            <input
              className="field-line mt-1"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              placeholder={shortAddress(user.address)}
            />
          </label>
          <button className="btn-ink" disabled={busy}>
            Join
          </button>
          {error && (
            <p role="alert" className="font-mono text-xs text-signal">
              ! {error}
            </p>
          )}
        </form>
      )}
    </main>
  );
}
