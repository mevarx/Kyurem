import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useDecisions, usePolicy } from "../api/hooks";
import { Policy } from "./Policy";

vi.mock("../api/hooks", () => ({ useDecisions: vi.fn(), usePolicy: vi.fn() }));

const mockedUseDecisions = vi.mocked(useDecisions);
const mockedUsePolicy = vi.mocked(usePolicy);

describe("Policy page", () => {
  beforeEach(() => {
    mockedUsePolicy.mockReturnValue({
      data: {
        mode: "warn",
        default: "deny",
        rules: [{ name: "allow-echo", caller: "echo", callee: "upper", skills: ["reverse"], effect: "allow" }],
        callers: ["echo"],
        callees: ["upper"],
        matrix: [{ caller: "echo", callee: "upper", decision: "allow" }],
      },
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof usePolicy>);
    mockedUseDecisions.mockReturnValue({
      data: {
        items: [{
          timestamp: "2026-11-16T10:00:00Z",
          kind: "auth",
          caller: "echo",
          callee: "upper",
          decision: "deny",
          reason: "fixture denied",
        }],
        total: 1,
      },
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useDecisions>);
  });

  it("renders read-only policy rules, matrix and audit log without local approval controls", () => {
    render(<MemoryRouter><Policy /></MemoryRouter>);

    expect(screen.getByLabelText("Policy summary")).toBeInTheDocument();
    expect(within(screen.getByRole("article", { name: "Policy rules" })).getAllByText("allow-echo")[0]).toBeInTheDocument();
    expect(screen.getByLabelText("Caller by callee matrix")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Recent decisions")).getByText(/fixture denied/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Decision review queue")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Decision approval")).not.toBeInTheDocument();
  });

  it("filters decisions by kind", () => {
    render(<MemoryRouter><Policy /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "auth" } });
    expect(mockedUseDecisions).toHaveBeenLastCalledWith("auth", 100);
  });
});
