import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useIntegrations } from "../api/hooks";
import { Integrations } from "./Integrations";

vi.mock("../api/hooks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/hooks")>();
  return { ...actual, useIntegrations: vi.fn() };
});

const mockedUseIntegrations = vi.mocked(useIntegrations);

describe("Integrations page", () => {
  beforeEach(() => {
    mockedUseIntegrations.mockReturnValue({
      data: {
        items: [
          {
            id: "claude-code",
            label: "Claude Code",
            configured: true,
            last_outcome: "ok",
            last_seen_at: "2026-11-16T10:00:00Z",
          },
          {
            id: "codex",
            label: "Codex",
            configured: false,
            last_outcome: null,
            last_seen_at: null,
          },
        ],
      },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useIntegrations>);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders page kicker, filters presets, and auto-resets copy status", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter>
        <Integrations />
      </MemoryRouter>,
    );

    expect(screen.getByText("Manage")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Claude Code" })).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: /Search integrations/i }), {
      target: { value: "codex" },
    });
    expect(screen.queryByRole("heading", { name: "Claude Code" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Codex" })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Copy command.*Codex/i }));
    });
    expect(writeText).toHaveBeenCalledWith(
      "kyurem sync --source codex --url http://127.0.0.1:8082 --outcome ok",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Command copied.");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});
