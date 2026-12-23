import {
  type DehydrateOptions,
  dehydrate,
  type FetchQueryOptions,
  HydrationBoundary,
  hashKey,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { getQueryClient } from "./get-query-client";
import { ApiError, type ResponseUnwrapPort } from "./response-unwrap-port";
import type { ServerFetchPort } from "./server-fetch-port";

export type PrefetchRetry = FetchQueryOptions["retry"];
export type PrefetchErrorHandler = (
  error: unknown,
  spec: PrefetchSpec,
) => void | Promise<void>;

export const PREFETCH_DEFAULTS = {
  retry: false,
  createQueryClient: getQueryClient,
} as const satisfies {
  retry: PrefetchRetry;
  createQueryClient: () => QueryClient;
};

export interface PrefetchSpec {
  queryKey: QueryKey;
  path: string;
  retry?: PrefetchRetry;
}

export interface PrefetchedProps {
  fetcher: ServerFetchPort;
  unwrap: ResponseUnwrapPort;
  queries: readonly PrefetchSpec[];
  children: ReactNode;
  retry?: PrefetchRetry;
  createQueryClient?: () => QueryClient;
  onPrefetchError?: PrefetchErrorHandler;
  /** Passed to `dehydrate()`: controls which queries dehydrate, error redaction, and serialization. */
  dehydrateOptions?: DehydrateOptions;
}

function checkUniqueQueryKeys(queries: readonly PrefetchSpec[]): void {
  const seen = new Set<string>();
  for (const spec of queries) {
    const hashed = hashKey(spec.queryKey);
    if (seen.has(hashed)) {
      throw new ApiError(
        `Prefetched got two queries with the same queryKey (${JSON.stringify(spec.queryKey)}); fetchQuery would dedupe them to one path and silently drop the other.`,
      );
    }
    seen.add(hashed);
  }
}

async function reportFailures(
  queryClient: QueryClient,
  queries: readonly PrefetchSpec[],
  onPrefetchError: PrefetchErrorHandler,
): Promise<void> {
  await Promise.all(
    queries.map((spec) => {
      const state = queryClient.getQueryState(spec.queryKey);
      return state?.status === "error"
        ? onPrefetchError(state.error, spec)
        : undefined;
    }),
  );
}

/**
 * Server Component: prefetches every query in parallel on a per-request
 * client and hands the successful ones to the browser. A failed query is left
 * out of the dehydrated state, so the browser hook fetches it itself.
 */
export async function Prefetched({
  fetcher,
  unwrap,
  queries,
  children,
  retry = PREFETCH_DEFAULTS.retry,
  createQueryClient = PREFETCH_DEFAULTS.createQueryClient,
  onPrefetchError,
  dehydrateOptions,
}: PrefetchedProps): Promise<ReactElement> {
  checkUniqueQueryKeys(queries);
  const queryClient = createQueryClient();
  // prefetchQuery resolves on failure too (fetchQuery(...).catch(noop)), so one
  // rejection never stops the others. It is deprecated from 5.102 in favour of
  // query(), which the ^5 peer range does not guarantee.
  await Promise.all(
    queries.map((spec) =>
      queryClient.prefetchQuery({
        queryKey: spec.queryKey,
        queryFn: () =>
          fetcher.fetch(spec.path).then((response) => unwrap.unwrap(response)),
        retry: spec.retry ?? retry,
      }),
    ),
  );
  if (onPrefetchError !== undefined) {
    await reportFailures(queryClient, queries, onPrefetchError);
  }
  return (
    <HydrationBoundary state={dehydrate(queryClient, dehydrateOptions)}>
      {children}
    </HydrationBoundary>
  );
}
