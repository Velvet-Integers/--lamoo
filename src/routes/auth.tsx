import { authMessage } from "@/lib/lab/auth-errors";
import { cloudEnabled, hostedOAuth } from "@/lib/lab/features";
import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Label, Mark } from "@/components/lab/Wordmark";
import { lovable as accountProvider } from "@/integrations/lovable/index";
import { supabase } from "@/integrations/supabase/client";
import { useUser } from "@/lib/lab/cloud";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in · ???" },
      {
        name: "description",
        content: "Sign in to sync your agents privately across devices and to work with your team.",
      },
      { property: "og:title", content: "Sign in · ???" },
      {
        property: "og:description",
        content: "Sign in to sync your agents privately and work with your team.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Auth,
});

const RETURN_KEY = "qqq.return";

function Auth() {
  const { user } = useUser();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!user) return;
    const back = window.sessionStorage.getItem(RETURN_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
    const join = back?.match(/^\/join\/([a-f0-9]{32,})$/);
    if (join?.[1]) void navigate({ to: "/join/$token", params: { token: join[1] }, replace: true });
    else void navigate({ to: "/work", replace: true });
  }, [user, navigate]);

  if (!cloudEnabled)
    return (
      <main className="mx-auto max-w-[960px] px-6 py-20">
        <h1 className="display-type text-6xl">Local workspace</h1>
        <p className="mt-6 max-w-prose">
          Accounts and private links need a configured Supabase project. You can run the lab,
          compare variants and export files in this browser.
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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    const action = mode === "in" ? "sign-in" : "sign-up";
    try {
      const res =
        mode === "in"
          ? await supabase.auth.signInWithPassword({ email, password })
          : await supabase.auth.signUp({
              email,
              password,
              options: { emailRedirectTo: window.location.origin },
            });
      if (res.error) return setError(authMessage(res.error, action));
      if (mode === "up" && !res.data.session)
        setNotice("Check your inbox and confirm your address, then sign in here.");
    } catch {
      setError(authMessage(null, action));
    } finally {
      setBusy(false);
    }
  };

  const googleSignIn = async () => {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const result = await accountProvider.auth.signInWithOAuth("google", {
        redirect_uri: window.location.origin,
      });
      if (result.error) setError(authMessage(null, "google"));
    } catch {
      setError(authMessage(null, "google"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid max-w-[1500px] gap-12 px-4 pb-24 pt-12 sm:px-8 lg:grid-cols-2">
      <div>
        <div className="flex items-center gap-3">
          <Mark />
          <Label>Account</Label>
        </div>
        <h1 className="display-type mt-6 text-[16vw] sm:text-8xl">
          {mode === "in" ? "Sign in" : "Sign up"}
        </h1>
        <p className="mt-5 max-w-[44ch] text-lg text-ink/80">
          Optional. The lab works without an account and keeps guest work in this browser. Sign in
          to sync it privately, create share links and run team experiments.
        </p>
      </div>
      <div className="max-w-md">
        <div className="space-y-2" hidden={!hostedOAuth}>
          <button
            type="button"
            disabled={busy}
            onClick={() => void googleSignIn()}
            className="flex h-11 w-full items-center justify-center border border-[#747775] bg-white pl-3 pr-3 text-sm font-medium text-[#1F1F1F]"
          >
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              className="mr-[10px] size-[18px]"
            >
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            Continue with Google
          </button>
        </div>
        <div hidden={!hostedOAuth} className="my-6 flex items-center gap-3">
          <span className="h-px flex-1 bg-rule" />
          <Label className="text-muted-foreground">or email</Label>
          <span className="h-px flex-1 bg-rule" />
        </div>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <label className="block">
            <Label>Email</Label>
            <input
              className="field-line mt-1"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block">
            <Label>Password</Label>
            <input
              className="field-line mt-1"
              type="password"
              required
              minLength={8}
              autoComplete={mode === "in" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="btn-ink w-full" disabled={busy}>
            {mode === "in" ? "Sign in" : "Create account"}
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-3 font-mono text-xs text-signal">
            ! {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-3 font-mono text-xs text-sage-deep">
            {notice}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          className="label-mono mt-5 underline underline-offset-4"
          onClick={() => {
            setMode(mode === "in" ? "up" : "in");
            setError("");
            setNotice("");
          }}
        >
          {mode === "in" ? "No account yet? Sign up" : "Have an account? Sign in"}
        </button>
      </div>
    </main>
  );
}
