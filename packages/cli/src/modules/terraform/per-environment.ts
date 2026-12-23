/** A value for every environment, with overrides for some. */
export interface PerEnvironment<T> {
  readonly fallback: T;
  readonly overrides: ReadonlyMap<string, T>;
}

export function valueIn<T>(values: PerEnvironment<T>, environment: string): T {
  return values.overrides.get(environment) ?? values.fallback;
}

/** A bare `<value>` applies everywhere, `<env>:<value>` overrides one environment. */
export function parsePerEnvironment<T>(
  label: string,
  entries: readonly string[],
  fallback: T,
  environments: readonly string[],
  parse: (value: string) => T,
): PerEnvironment<T> {
  let bare: T | undefined;
  const overrides = new Map<string, T>();
  for (const entry of entries) {
    const colon = entry.indexOf(":");
    if (colon === -1) {
      if (bare !== undefined) {
        throw new Error(`${label} has more than one bare value.`);
      }
      bare = parse(entry);
      continue;
    }
    const environment = entry.slice(0, colon);
    if (!environments.includes(environment)) {
      throw new Error(
        `${label} names ${environment}, which is not one of terraform.environments (${environments.join(", ")}).`,
      );
    }
    if (overrides.has(environment)) {
      throw new Error(`${label} lists ${environment} twice.`);
    }
    overrides.set(environment, parse(entry.slice(colon + 1)));
  }
  return { fallback: bare ?? fallback, overrides };
}
