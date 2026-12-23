export interface ApiErrorOptions {
  status?: number;
  code?: string;
}

export class ApiError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;

  constructor(message: string, options?: ApiErrorOptions) {
    super(message);
    this.name = "ApiError";
    this.status = options?.status;
    this.code = options?.code;
  }
}

/**
 * Generic over the unwrap method rather than the interface itself: one
 * selected port instance (eden-treaty vs passthrough) is configured once by
 * the consuming app and then reused across every query/mutation, each with
 * its own TData.
 */
export interface ResponseUnwrapPort {
  unwrap<TData>(response: unknown): TData;
}
