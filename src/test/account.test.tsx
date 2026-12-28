import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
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

it("offers just Google and email in both account modes", async () => {
  // Render the actual auth route without submitting any account credentials.
  vi.stubEnv("VITE_LAB_OAUTH", "true");
  vi.stubEnv("VITE_SUPABASE_URL", window.location.origin);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", crypto.randomUUID());
  const { Route } = await import("@/routes/auth");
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
  for (const mode of ["in", "up"]) {
    await screen.findByRole("heading", { name: mode === "in" ? "Sign in" : "Sign up" });
    const actions = screen
      .getAllByRole("button", { hidden: true })
      .map((b) => b.textContent?.trim());
    expect(actions).toEqual([
      "Continue with Google",
      mode === "in" ? "Sign in" : "Create account",
      mode === "in" ? "No account yet? Sign up" : "Have an account? Sign in",
    ]);
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "autocomplete",
      mode === "in" ? "current-password" : "new-password",
    );
    fireEvent.click(
      screen.getByRole("button", { name: mode === "in" ? /No account yet/ : /Have an account/ }),
    );
  }
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
});
