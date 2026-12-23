import { afterEach, describe, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { passthroughUnwrapAdapter } from "../src/adapters/passthrough";
import { createApiHooks } from "../src/index";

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

describe("createApiHooks", () => {
  test("both hooks unwrap through the same injected port", async () => {
    const { useApiQuery, useApiMutation } = createApiHooks(
      passthroughUnwrapAdapter(),
    );
    const client = new QueryClient();

    const query = renderHook(
      () =>
        useApiQuery<{ id: string }>({
          queryKey: ["user"],
          queryFn: async () => ({ id: "1" }),
        }),
      { wrapper: wrapperFor(client) },
    );
    await waitFor(() => expect(query.result.current.isSuccess).toBe(true));
    expect(query.result.current.data).toEqual({ id: "1" });

    const mutation = renderHook(
      () =>
        useApiMutation<{ id: string }, void>({
          mutationFn: async () => ({ id: "2" }),
        }),
      { wrapper: wrapperFor(client) },
    );
    mutation.result.current.mutate();
    await waitFor(() => expect(mutation.result.current.isSuccess).toBe(true));
    expect(mutation.result.current.data).toEqual({ id: "2" });
  });

  test("useApiMutation from the pair invalidates against the ambient provider's own client", async () => {
    const { useApiMutation } = createApiHooks(passthroughUnwrapAdapter());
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
});
