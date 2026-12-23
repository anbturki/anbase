import { BINDING_NAME_SOURCE } from "../workers";

/** A per-binding option answer: one bare value for every binding, `<BINDING>=<value>` for one. */
export interface BindingOptions {
  readonly fallback: string;
  readonly overrides: ReadonlyMap<string, string>;
}

const ENTRY_SEPARATOR = ",";
const OVERRIDE_SEPARATOR = "=";

/** A pattern for `<value>` and `<BINDING>=<value>` entries, comma-separated, or empty. */
export function bindingOptionsPattern(valueSource: string): RegExp {
  const entry = `(?:${BINDING_NAME_SOURCE}${OVERRIDE_SEPARATOR})?(?:${valueSource})`;
  return new RegExp(`^(?:${entry}(?:${ENTRY_SEPARATOR}${entry})*)?$`);
}

export function bindingOptionsFormat(values: string): string {
  return `${values} for every Durable Object, and/or <BINDING>=<${values}> for one, comma-separated`;
}

function checkOnce(label: string, seen: Set<string>, what: string): void {
  if (seen.has(what)) throw new Error(`${label} lists ${what} twice.`);
  seen.add(what);
}

/** Parses a per-binding option answer; every binding it names must be one `bindings` declares. */
export function parseBindingOptions(
  label: string,
  raw: unknown,
  spec: {
    readonly pattern: RegExp;
    readonly format: string;
    readonly fallback: string;
  },
  bindings: readonly string[],
  owner = "durableObjects",
): BindingOptions {
  const value = raw ?? "";
  if (typeof value !== "string" || !spec.pattern.test(value)) {
    throw new Error(`${label} must be ${spec.format}, not ${String(raw)}.`);
  }
  let fallback = spec.fallback;
  const overrides = new Map<string, string>();
  const seen = new Set<string>();
  const entries = value === "" ? [] : value.split(ENTRY_SEPARATOR);
  for (const entry of entries) {
    const at = entry.indexOf(OVERRIDE_SEPARATOR);
    if (at === -1) {
      checkOnce(label, seen, "a value for every Durable Object");
      fallback = entry;
      continue;
    }
    const binding = entry.slice(0, at);
    if (!bindings.includes(binding)) {
      throw new Error(
        `${label} names ${binding}, which is not one of ${owner}' bindings (${bindings.join(", ") || "none"}).`,
      );
    }
    checkOnce(label, seen, binding);
    overrides.set(binding, entry.slice(at + 1));
  }
  return { fallback, overrides };
}

export function optionFor(options: BindingOptions, binding: string): string {
  return options.overrides.get(binding) ?? options.fallback;
}
