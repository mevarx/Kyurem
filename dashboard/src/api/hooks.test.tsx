import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useIntegrations } from "./hooks";

function renderIntegrations(refetchInterval?: number) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
  const hook = renderHook(() => useIntegrations({ refetchInterval }), {
    wrapper: ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { ...hook, client };
}

afterEach(() => vi.unstubAllGlobals());

describe("management query recovery", () => {
  it.each([401, 403, 404])("does not retry HTTP %i", async (status) => {
    const fetchMock = vi.fn(async () => Response.json({ error: { message: "fixture error" } }, { status }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderIntegrations();
    await waitFor(() => expect(result.current.error).toMatchObject({ status }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries an HTTP 503 once and displays the recovered result", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderIntegrations();
    await waitFor(() => expect(result.current.data).toEqual({ items: [] }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts the request when the last consumer leaves", async () => {
    let signal: AbortSignal | undefined | null;
    vi.stubGlobal("fetch", vi.fn((_url, options: RequestInit) => {
      signal = options.signal;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
      });
    }));
    const { unmount } = renderIntegrations();
    await waitFor(() => expect(signal?.aborted).toBe(false));
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
