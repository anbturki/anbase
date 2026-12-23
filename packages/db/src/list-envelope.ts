import type { KeysetPage } from "./keyset-page";

const LIST_ENVELOPE_OBJECT = "list";

export interface ListEnvelope<T> {
  object: typeof LIST_ENVELOPE_OBJECT;
  data: T[];
  hasMore: boolean;
  nextCursor: string | null;
}

export function toListEnvelope<T>(page: KeysetPage<T>): ListEnvelope<T> {
  return {
    object: LIST_ENVELOPE_OBJECT,
    data: page.items,
    hasMore: page.hasMore,
    nextCursor: page.nextCursor,
  };
}
