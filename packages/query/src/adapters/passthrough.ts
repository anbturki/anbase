import type { ResponseUnwrapPort } from "../response-unwrap-port";

export function passthroughUnwrapAdapter(): ResponseUnwrapPort {
  return {
    unwrap<TData>(response: unknown): TData {
      return response as TData;
    },
  };
}
