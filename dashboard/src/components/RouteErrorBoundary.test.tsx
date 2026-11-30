import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { App } from "../App";
import { ThemeProvider } from "../lib/ThemeProvider";

vi.mock("../pages/Overview", () => ({
  Overview: () => { throw new Error("fixture route exception"); },
}));

it("keeps navigation available when a route throws and recovers on navigation", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <MemoryRouter><App /></MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
    { onCaughtError: () => undefined },
  );
  expect(await screen.findByRole("heading", { name: "This page could not load" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reload page" })).toBeVisible();
  expect(screen.queryByText("fixture route exception")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(await screen.findByRole("heading", { name: "Settings", level: 1 })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Reload page" })).not.toBeInTheDocument();
});
