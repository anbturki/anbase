import { afterEach, describe, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { passthroughUnwrapAdapter } from "../src/adapters/passthrough";
import { createUseApiMutation } from "../src/index";

afterEach(() => {
  cleanup();
});

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

const useApiMutation = createUseApiMutation(passthroughUnwrapAdapter());

describe("createUseApiMutation", () => {
  test("unwraps the mutation function's response through the injected port", async () => {
    const client = new QueryClient();
    const { result } = renderHook(
      () =>
        useApiMutation<{ id: string }, string>({
          mutationFn: async (id) => ({ id }),
        }),
      { wrapper: wrapperFor(client) },
    );

    result.current.mutate("user-1");

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ id: "user-1" });
  });

  test("invalidates the given keys against the ambient provider's own client", async () => {
    const providerClient = new QueryClient();
    const invalidated: unknown[] = [];
    providerClient.invalidateQueries = mock((filters) => {
      invalidated.push(filters?.queryKey);
      return Promise.resolve();
    });

    const { result } = renderHook(
      () =>
        useApiMutation<{ id: string }, void>({
          mutationFn: async () => ({ id: "1" }),
          invalidateKeys: [["users"]],
        }),
      { wrapper: wrapperFor(providerClient) },
    );

    result.current.mutate();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invalidated).toEqual([["users"]]);
  });

  test("still calls the caller's own onSuccess after invalidating", async () => {
    const client = new QueryClient();
    let onSuccessCalled = false;

    const { result } = renderHook(
      () =>
        useApiMutation<{ id: string }, void>({
          mutationFn: async () => ({ id: "1" }),
          onSuccess: () => {
            onSuccessCalled = true;
          },
        }),
      { wrapper: wrapperFor(client) },
    );

    result.current.mutate();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(onSuccessCalled).toBe(true);
  });
});
