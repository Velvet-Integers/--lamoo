import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { COMMANDS, execute } from "@/lib/lab/terminal";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("opens the public puzzle from the terminal and resolves it on a direct visit", async () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const navigate = vi.fn();
    expect(COMMANDS.filter(({ name }) => name === "daily")).toHaveLength(1);
    await execute("daily", navigate);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/daily");
    expect(router.matchRoutes("/daily").at(-1)?.routeId).toBe("/daily");
  });
});
