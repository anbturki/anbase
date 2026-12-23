"use client";

import type {
  QueryKey,
  UseQueryOptions,
  UseQueryResult,
} from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import type { ApiError, ResponseUnwrapPort } from "./response-unwrap-port";

export interface ApiQueryOptions<
  TData,
  TError = ApiError,
  TQueryKey extends QueryKey = QueryKey,
> extends Omit<UseQueryOptions<TData, TError, TData, TQueryKey>, "queryFn"> {
  queryFn: () => Promise<unknown>;
}

/**
 * A hook factory so a consuming app wires its unwrap port once (which
 * adapter matches its backend's response shape) rather than at every
 * call-site.
 */
export function createUseApiQuery(unwrapPort: ResponseUnwrapPort) {
  return function useApiQuery<
    TData,
    TError = ApiError,
    TQueryKey extends QueryKey = QueryKey,
  >(
    options: ApiQueryOptions<TData, TError, TQueryKey>,
  ): UseQueryResult<TData, TError> {
    const { queryFn, ...rest } = options;
    return useQuery<TData, TError, TData, TQueryKey>({
      ...rest,
      queryFn: async () => unwrapPort.unwrap<TData>(await queryFn()),
    });
  };
}
