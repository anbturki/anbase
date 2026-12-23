/** Helpers for writing generated TypeScript source. */
export function includeIf(enabled: boolean, text: string): string {
  return enabled ? text : "";
}

export function quotedList(items: readonly string[]): string {
  return items.map((item) => `"${item}"`).join(", ");
}
