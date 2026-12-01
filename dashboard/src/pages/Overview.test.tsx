import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useCosts, useOverview, useTasks } from "../api/hooks";
import { Overview } from "./Overview";

vi.mock("../api/hooks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/hooks")>();
  return {
    ...actual,
    useOverview: vi.fn(),
    useCosts: vi.fn(),
    useTasks: vi.fn(),
  };
});

const mockedUseOverview = vi.mocked(useOverview);
const mockedUseCosts = vi.mocked(useCosts);
const mockedUseTasks = vi.mocked(useTasks);

describe("Overview page", () => {
  beforeEach(() => {
    mockedUseOverview.mockReturnValue({
      data: {
        tasks_total: 12,
        tasks_succeeded: 10,
        tasks_failed: 2,
        error_rate: 2 / 12,
        p50_task_duration_ms: 120,
        p95_task_duration_ms: 480,
        active_agents: 2,
        spans_total: 36,
        total_cost_usd: 0.42,
        tasks_over_time: [],
        cost_over_time: [],
        top_agents_by_cost: [],
        top_failing_agents: [],
        recent_failed_tasks: [
          {
            task_id: "task-fail-1",
            trace_id: "trace-1",
            status: "failed",
            started_at: "2026-11-16T10:00:00Z",
            duration_ms: 480,
            agents: ["echo"],
            root_caller: "planner",
            cost_usd: 0.05,
            input_tokens: 100,
            output_tokens: 20,
            tokens_known: true,
            span_count: 3,
            error_type: "timeout",
            error_message: "upstream timed out",
          },
        ],
      },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useOverview>);

    mockedUseCosts.mockReturnValue({
      data: { input_tokens: 1000, output_tokens: 250 },
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useCosts>);

    mockedUseTasks.mockReturnValue({
      data: { items: [], total: 0, limit: 100, offset: 0 },
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useTasks>);
  });

  it("renders streamlined overview without duplicate gateway strip or window comparison", () => {
    render(
      <MemoryRouter>
        <Overview />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open task/i })).toHaveAttribute("href", "/tasks/task-fail-1");
    expect(screen.queryByLabelText("Gateway health")).not.toBeInTheDocument();
    expect(screen.queryByText("Window comparison")).not.toBeInTheDocument();
  });

  it("reads and updates the time range in URL search params", () => {
    render(
      <MemoryRouter initialEntries={["/?range=7d"]}>
        <Overview />
      </MemoryRouter>,
    );

    expect(mockedUseOverview).toHaveBeenCalledWith({ from: "7d" }, expect.any(Object));
    fireEvent.click(screen.getByRole("radio", { name: "1h" }));
    expect(mockedUseOverview).toHaveBeenLastCalledWith({ from: "1h" }, expect.any(Object));
  });
});
