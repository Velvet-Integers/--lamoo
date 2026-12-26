import { cloudEnabled } from "@/lib/lab/features";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { FilmViewer } from "@/components/lab/Photo";
import { SiteHeader } from "@/components/lab/SiteHeader";
import { TerminalOverlay } from "@/components/lab/Terminal";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { scheduleSync, setUser, syncNow, useSync } from "@/lib/lab/cloud";
import { resetRuns } from "@/lib/lab/engine";
import { onLocalChange, useStorageError } from "@/lib/lab/store";
import { clearTerminal, setTerminalOpen } from "@/lib/lab/terminal";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "???" },
      {
        name: "description",
        content:
          "A living software lab. Describe a problem or bring a website, try three working solutions and evolve the best one.",
      },
      { property: "og:title", content: "???" },
      {
        property: "og:description",
        content:
          "A living software lab. Describe a problem or bring a website, try three working solutions and evolve the best one.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/frames/question-cow.webp", type: "image/webp" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/** Storage and sync problems, shown on every page as soon as they happen. */
function ServiceNotices() {
  const storage = useStorageError();
  const sync = useSync();
  if (!storage && !sync.error) return null;
  return (
    <div
      role="alert"
      className="border-b border-signal bg-card px-4 py-2 font-mono text-xs text-signal sm:px-8"
    >
      {storage && <p>! {storage}</p>}
      {sync.error && <p>! {sync.error}</p>}
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    onLocalChange(scheduleSync);
    // When the signed-in person changes, nothing private from the last one may stay on screen.
    const apply = (u: Parameters<typeof setUser>[0]) => {
      if (!setUser(u)) return;
      resetRuns();
      clearTerminal();
      queryClient.clear();
    };
    if (!cloudEnabled) {
      apply(null);
      return;
    }
    void supabase.auth.getSession().then(({ data }) => apply(data.session?.user ?? null));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        event !== "SIGNED_IN" &&
        event !== "SIGNED_OUT" &&
        event !== "USER_UPDATED" &&
        event !== "INITIAL_SESSION"
      )
        return;
      apply(session?.user ?? null);
    });
    const online = () => void syncNow();
    window.addEventListener("online", online);
    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener("online", online);
    };
  }, [queryClient]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setTerminalOpen(true);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "/") {
        e.preventDefault();
        const focusGoal = () => document.getElementById("goal")?.focus();
        if (document.getElementById("goal")) focusGoal();
        else void router.navigate({ to: "/" }).then(() => requestAnimationFrame(focusGoal));
      } else if (e.key === "g") void router.navigate({ to: "/gallery" });
      else if (e.key === "e") void router.navigate({ to: "/enterprise" });
      else if (e.key === "w") void router.navigate({ to: "/work" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return (
    <QueryClientProvider client={queryClient}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:bg-ink focus:px-3 focus:py-2 focus:text-paper"
      >
        Skip to content
      </a>
      <SiteHeader />
      <ServiceNotices />
      <div id="main">
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
      </div>
      <TerminalOverlay />
      <FilmViewer />
      <Toaster position="bottom-right" />
    </QueryClientProvider>
  );
}
