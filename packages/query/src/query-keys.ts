const QUERY_KEY_SEGMENTS = ["list", "detail"] as const;

type QueryKeySegment = (typeof QUERY_KEY_SEGMENTS)[number];

export type QueryKeyFactory = {
  all: readonly [string];
  list: (
    filters?: Record<string, unknown>,
  ) => readonly [string, QueryKeySegment, Record<string, unknown> | undefined];
  detail: (
    id: string | number,
  ) => readonly [string, QueryKeySegment, string | number];
};

export function createQueryKeyFactory(scope: string): QueryKeyFactory {
  return {
    all: [scope] as const,
    list: (filters) => [scope, "list", filters] as const,
    detail: (id) => [scope, "detail", id] as const,
  };
}
