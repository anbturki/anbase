import { QueryClient } from "@tanstack/react-query";

const DEFAULT_STALE_TIME_MS = 30_000;
const DEFAULT_RETRY_COUNT = 1;

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        retry: DEFAULT_RETRY_COUNT,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

/**
 * Server requests must never share a cache across users, so the server
 * branch always builds fresh; the browser keeps one instance across renders.
 */
export function getQueryClient(): QueryClient {
  if (typeof window === "undefined") {
    return makeQueryClient();
  }
  if (browserQueryClient === undefined) {
    browserQueryClient = makeQueryClient();
  }
  return browserQueryClient;
}
