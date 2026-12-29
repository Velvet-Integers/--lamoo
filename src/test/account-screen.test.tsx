import { afterEach, expect, it, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it("opens the wallet chooser without collecting credentials or signing on load", async () => {
  // Render the actual auth route without submitting any account credentials.
  vi.stubEnv("VITE_SUPABASE_URL", window.location.origin);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", crypto.randomUUID());
  const { Route } = await import("@/routes/auth");
  const { setUser } = await import("@/lib/lab/cloud");
  setUser(null);
  const root = createRootRoute();
  const account = createRoute({
    getParentRoute: () => root,
    path: "/auth",
    component: Route.options.component!,
  });
  const router = createRouter({
    routeTree: root.addChildren([account]),
    history: createMemoryHistory({ initialEntries: ["/auth"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("heading", { name: /wallet|sign in|connect/i });
  expect(document.body).toHaveTextContent(/wallet/i);
  expect(document.body).not.toHaveTextContent(/with google|sign up|with email|lovable/i);
  expect(document.querySelector('input[type="email"],input[type="password"]')).toBeNull();
  await screen.findByText(/No Solana wallet was found/i);
  const actions = screen
    .getAllByRole("link", { hidden: true })
    .map((b) => b.textContent || "")
    .join(" ");
  expect(actions).toMatch(/connect|phantom|solflare|wallet/i);
  expect(actions).not.toMatch(/google|email|create account/i);
});
