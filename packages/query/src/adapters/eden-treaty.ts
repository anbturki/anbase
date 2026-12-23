import type { ResponseUnwrapPort } from "../response-unwrap-port";
import { ApiError } from "../response-unwrap-port";

const DEFAULT_ERROR_MESSAGE = "The request failed.";

export interface EdenTreatyError {
  status: number;
  value: unknown;
}

export interface EdenTreatyResponse<TData> {
  data: TData | null;
  error: EdenTreatyError | null;
}

function messageFromErrorValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (
    value !== null &&
    typeof value === "object" &&
    "message" in value &&
    typeof (value as { message: unknown }).message === "string"
  ) {
    return (value as { message: string }).message;
  }
  return DEFAULT_ERROR_MESSAGE;
}

export function edenTreatyUnwrapAdapter(): ResponseUnwrapPort {
  return {
    unwrap<TData>(response: unknown): TData {
      const { data, error } = response as EdenTreatyResponse<TData>;
      if (error !== null) {
        throw new ApiError(messageFromErrorValue(error.value), {
          status: error.status,
        });
      }
      return data as TData;
    },
  };
}
