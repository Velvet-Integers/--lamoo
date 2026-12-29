import { cloudEnabled } from "@/lib/lab/features";
import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  AccountPanel,
  MigratePanel,
  RecoverPanel,
  SignInPanel,
} from "@/components/lab/AccountPanels";
import { Label, Mark } from "@/components/lab/Wordmark";
import { useUser } from "@/lib/lab/cloud";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Connect wallet · ???" },
      {
        name: "description",
        content:
          "Sign in to ??? with a Solana wallet by signing a one-time message. No email, no transaction. Guest mode keeps working without an account.",
      },
      { property: "og:title", content: "Connect wallet · ???" },
      {
        property: "og:description",
        content:
          "Sign in with a Solana wallet to sync your agents privately and work with your team.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Auth,
});

const RETURN_KEY = "qqq.return";

function Auth() {
  const { user, ready } = useUser();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) return;
    const back = window.sessionStorage.getItem(RETURN_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
    const join = back?.match(/^\/join\/([a-f0-9]{32,})$/);
    if (join?.[1]) void navigate({ to: "/join/$token", params: { token: join[1] }, replace: true });
  }, [user, navigate]);

  if (!cloudEnabled)
    return (
      <main className="mx-auto max-w-[960px] px-6 py-20">
        <h1 className="display-type text-6xl">Local workspace</h1>
        <p className="mt-6 max-w-prose">
          Wallet sign-in needs a configured server. You can still create agents, compare
          alternatives and export your work in this browser.
        </p>
        <button
          type="button"
          className="btn-ink mt-6"
          onClick={() => void navigate({ to: "/work" })}
        >
          View my work
        </button>
      </main>
    );
  return (
    <main className="mx-auto grid max-w-[1500px] gap-12 px-4 pb-24 pt-12 sm:px-8 lg:grid-cols-2">
      <div>
        <div className="flex items-center gap-3">
          <Mark />
          <Label>Account</Label>
        </div>
        <h1 className="display-type mt-6 text-[14vw] sm:text-8xl">
          {ready && user ? "Your wallet" : "Connect wallet"}
        </h1>
        <p className="mt-5 max-w-[44ch] text-lg text-ink/80">
          Optional. The lab works without an account and keeps guest work in this browser. Sign in
          with a Solana wallet to sync it privately, create share links and run team experiments.
        </p>
        <p className="mt-4 max-w-[52ch] font-mono text-xs text-muted-foreground">
          Guest work is never uploaded by signing in. You move it into the account yourself from My
          work. Signing out removes the account's work from this browser and leaves it in your
          private storage.
        </p>
      </div>
      <div className="max-w-xl space-y-6" aria-busy={!ready}>
        {!ready ? null : user ? (
          <AccountPanel user={user} />
        ) : (
          <>
            <SignInPanel />
            <MigratePanel />
            <RecoverPanel />
          </>
        )}
      </div>
    </main>
  );
}
