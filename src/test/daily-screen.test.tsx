import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { DailyPlay } from "@/components/lab/DailyPlay";
import { EPOCH, resolve } from "@/lib/lab/daily/engine";
import { clearBook, getBook, summary } from "@/lib/lab/daily/records";

afterEach(() => {
  cleanup();
  clearBook();
  vi.restoreAllMocks();
});

it("keeps a guest's first prediction, blocks unsafe input and clears peer data on rerun", async () => {
  const scroll = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: () => {},
  });
  try {
    const root = createRootRoute();
    const daily = createRoute({
      getParentRoute: () => root,
      path: "/daily",
      component: () => <DailyPlay r={resolve({}, EPOCH)} today={EPOCH} />,
    });
    const router = createRouter({
      routeTree: root.addChildren([daily]),
      history: createMemoryHistory({ initialEntries: ["/daily"] }),
    });
    render(<RouterProvider router={router} />);
    const play = await screen.findByRole("button", { name: /lock in and run/i });
    expect(play).toBeDisabled();
    expect(screen.queryByText("In plain words")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /can't tell/i }));
    fireEvent.click(play);
    await screen.findByText("In plain words", {}, { timeout: 4500 });
    expect(summary(getBook())).toMatchObject({ played: 1, right: 1 });
    fireEvent.click(screen.getByText("Compare with a friend"));
    const input = screen.getByLabelText("Friend's result code");
    fireEvent.change(input, { target: { value: "<invalid>" } });
    expect(screen.getByText(/Paste a complete result code/)).toBeInTheDocument();
    const amount = screen.getByLabelText(/Merchant now requests/);
    const rerun = screen.getByRole("button", { name: "Rerun" });
    for (const value of ["-8", "8.5", "", "2000"]) {
      fireEvent.change(amount, { target: { value } });
      expect(rerun).toBeDisabled();
      expect(screen.getByRole("button", { name: /Copy link to this variation/ })).toBeDisabled();
    }
    fireEvent.change(amount, { target: { value: "8" } });
    fireEvent.click(screen.getByText(/Standard cancellation \(customer/));
    fireEvent.click(rerun);
    await screen.findByText(/The outcome changed/, {}, { timeout: 4500 });
    expect(screen.queryByLabelText("Friend's result code")).toBeNull();
    expect(summary(getBook())).toMatchObject({ played: 1, right: 1 });
  } finally {
    if (scroll) Object.defineProperty(Element.prototype, "scrollIntoView", scroll);
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
}, 15000);
