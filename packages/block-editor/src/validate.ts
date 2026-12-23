import type { MentionSource } from "./types";

function assertUnique(values: readonly string[], what: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`Two mention sources share the ${what} "${value}".`);
    }
    seen.add(value);
  }
}

export function assertMentionSources(
  sources: readonly MentionSource[],
  slashTrigger: string | null,
): void {
  for (const source of sources) {
    if (source.kind === "" || source.trigger === "") {
      throw new Error("A mention source needs a non-empty kind and trigger.");
    }
    if (source.trigger === slashTrigger) {
      throw new Error(
        `The mention source "${source.kind}" uses the slash trigger "${source.trigger}"; change \`slashTrigger\` or the source's trigger.`,
      );
    }
  }
  assertUnique(
    sources.map((source) => source.kind),
    "kind",
  );
  assertUnique(
    sources.map((source) => source.trigger),
    "trigger",
  );
}
