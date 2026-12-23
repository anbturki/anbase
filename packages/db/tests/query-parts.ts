/** postgres.js keeps a pending query's text and parameters on it, untyped. */
export function queryParts(query: object): { strings: unknown; args: unknown } {
  return {
    strings: "strings" in query ? query.strings : undefined,
    args: "args" in query ? query.args : undefined,
  };
}
