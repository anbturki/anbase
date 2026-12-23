"use client";

import type {
  QueryKey,
  UseMutationOptions,
  UseMutationResult,
} from "@tanstack/react-query";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ApiError, ResponseUnwrapPort } from "./response-unwrap-port";

export interface ApiMutationOptions<
  TData,
  TVariables = void,
  TError = ApiError,
  TOnMutateResult = unknown,
> extends Omit<
    UseMutationOptions<TData, TError, TVariables, TOnMutateResult>,
    "mutationFn"
  > {
  mutationFn: (variables: TVariables) => Promise<unknown>;
  invalidateKeys?: readonly QueryKey[];
}

/**
 * Same DI shape as createUseApiQuery. The query client the invalidation side
 * effect runs against is read via useQueryClient() inside the returned hook,
 * per render, deliberately never accepted as a factory-time argument: a
 * composition file that instead threads getQueryClient() in here would
 * capture whichever client existed at module-evaluation time. If that first
 * evaluation happens during a server render, that's a throwaway per-request
 * server client - every later browser call would go on invalidating an
 * orphaned instance nothing is subscribed to, not the real client the app's
 * QueryClientProvider renders from. useMutation itself already requires a
 * QueryClientProvider ancestor, so reading the client here adds no new
 * requirement. Toast/notification wiring stays the caller's job via
 * onSuccess/onError, not baked in here.
 */
export function createUseApiMutation(unwrapPort: ResponseUnwrapPort) {
  return function useApiMutation<
    TData,
    TVariables = void,
    TError = ApiError,
    TOnMutateResult = unknown,
  >(
    options: ApiMutationOptions<TData, TVariables, TError, TOnMutateResult>,
  ): UseMutationResult<TData, TError, TVariables, TOnMutateResult> {
    const queryClient = useQueryClient();
    const { mutationFn, invalidateKeys, onSuccess, ...rest } = options;
    return useMutation<TData, TError, TVariables, TOnMutateResult>({
      ...rest,
      mutationFn: async (variables) =>
        unwrapPort.unwrap<TData>(await mutationFn(variables)),
      onSuccess: (data, variables, onMutateResult, context) => {
        for (const key of invalidateKeys ?? []) {
          void queryClient.invalidateQueries({ queryKey: key });
        }
        return onSuccess?.(data, variables, onMutateResult, context);
      },
    });
  };
}
