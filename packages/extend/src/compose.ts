import { EXTENSION_ERROR_CODE, ExtensionError } from "./errors";
import type { HooksOf, OneOrMany, OverridesOf } from "./hook-types";

export interface ExtensionPlugin<Hooks, Overrides> {
  /** Lowercase letters, digits and `-`, optionally `@scope/` first. Unique per call. */
  readonly id: string;
  /** Plugin ids that must come earlier in the same `plugins` list. */
  readonly requires?: readonly string[];
  readonly hooks?: Hooks;
  readonly overrides?: Overrides;
}

export interface Extensions<
  Hooks,
  Overrides,
  Plugin extends ExtensionPlugin<Hooks, Overrides> = ExtensionPlugin<
    Hooks,
    Overrides
  >,
> {
  readonly hooks?: Hooks;
  readonly overrides?: Overrides;
  readonly plugins?: readonly Plugin[];
}

/** The extensions a package takes, from its hook and override signature interfaces. */
export type ExtensionsOf<HookSignatures, OverrideSignatures> = Extensions<
  HooksOf<HookSignatures>,
  OverridesOf<OverrideSignatures>
>;

export interface ExtensionPointLists<HookSignatures, OverrideSignatures> {
  readonly hooks: readonly (keyof HookSignatures & string)[];
  readonly overrides: readonly (keyof OverrideSignatures & string)[];
  /** Further top-level keys the package's own entry reads, e.g. email's `adapters`. */
  readonly extraKeys?: readonly string[];
}

/** Plugins first, in list order, then the caller's own hooks and overrides. */
export interface ComposedExtensions<HookSignatures, OverrideSignatures> {
  hooks<K extends keyof HookSignatures & string>(
    point: K,
  ): readonly HookSignatures[K][];
  overrides<K extends keyof OverrideSignatures & string>(
    point: K,
  ): readonly OverrideSignatures[K][];
  readonly pluginIds: readonly string[];
}

export const PLUGIN_ID_PATTERN = /^(?:@[a-z0-9-]+\/)?[a-z0-9][a-z0-9-]*$/;

export const EXTENSION_KEYS = ["hooks", "overrides", "plugins"] as const;
export const PLUGIN_KEYS = ["id", "requires", "hooks", "overrides"] as const;

const OWN_EXTENSIONS = "the caller's own extensions";

interface Source<HookSignatures, OverrideSignatures> {
  readonly label: string;
  readonly hooks: HooksOf<HookSignatures> | undefined;
  readonly overrides: OverridesOf<OverrideSignatures> | undefined;
}

/**
 * A value only when `record` holds `key` itself: an inherited one (a polluted
 * `Object.prototype.beforeSend`) is never read as an extension.
 */
function own<Record extends object, Key extends keyof Record>(
  record: Record | undefined,
  key: Key,
): Record[Key] | undefined {
  if (record === undefined || !Object.hasOwn(record, key)) return undefined;
  return record[key];
}

function isList<T>(value: OneOrMany<T>): value is readonly T[] {
  return Array.isArray(value);
}

function toList<T>(value: OneOrMany<T> | undefined): readonly T[] {
  if (value === undefined) return [];
  if (isList(value)) return value;
  return [value];
}

function checkKeys(
  record: object | undefined,
  allowed: readonly string[],
  label: string,
): void {
  if (record === undefined) return;
  const unknown = Object.keys(record).filter((key) => !allowed.includes(key));
  if (!unknown.length) return;
  throw new ExtensionError(
    `${label} names ${unknown.join(", ")}, which this package does not take.`,
    {
      code: EXTENSION_ERROR_CODE.UNKNOWN_EXTENSION_POINT,
      point: unknown.join(","),
      hint: `Use one of: ${allowed.join(", ")}.`,
    },
  );
}

function checkPlugins(
  plugins: readonly ExtensionPlugin<unknown, unknown>[],
): void {
  const seen = new Set<string>();
  for (const plugin of plugins) {
    const id = own(plugin, "id") ?? "";
    checkKeys(plugin, PLUGIN_KEYS, `Plugin ${id}`);
    if (!PLUGIN_ID_PATTERN.test(id)) {
      throw new ExtensionError(`Plugin id "${id}" is not valid.`, {
        code: EXTENSION_ERROR_CODE.INVALID_PLUGIN_ID,
        point: id,
        hint: "Use lowercase letters, digits and -, optionally with an @scope/ prefix.",
      });
    }
    if (seen.has(id)) {
      throw new ExtensionError(`Plugin ${id} is passed twice.`, {
        code: EXTENSION_ERROR_CODE.PLUGIN_DUPLICATE,
        point: id,
        hint: "Pass each plugin once in plugins.",
      });
    }
    const missing = (own(plugin, "requires") ?? []).filter(
      (required) => !seen.has(required),
    );
    if (missing.length) {
      throw new ExtensionError(
        `Plugin ${id} requires ${missing.join(", ")}, which must come earlier in plugins.`,
        {
          code: EXTENSION_ERROR_CODE.PLUGIN_REQUIRES,
          point: id,
          hint: `Add ${missing.join(", ")} before ${id} in plugins.`,
        },
      );
    }
    seen.add(id);
  }
}

/**
 * Validates every key once, at the composition root, and orders every hook
 * and override: plugins in list order, then the caller's own. Only own keys
 * are read, and a key the package does not take is refused.
 */
export function composeExtensions<HookSignatures, OverrideSignatures>(
  extensions: ExtensionsOf<HookSignatures, OverrideSignatures> | undefined,
  points: ExtensionPointLists<HookSignatures, OverrideSignatures>,
): ComposedExtensions<HookSignatures, OverrideSignatures> {
  checkKeys(
    extensions,
    [...EXTENSION_KEYS, ...(points.extraKeys ?? [])],
    OWN_EXTENSIONS,
  );
  const plugins = own(extensions, "plugins") ?? [];
  checkPlugins(plugins);
  const sources: Source<HookSignatures, OverrideSignatures>[] = [
    ...plugins.map((plugin) => ({
      label: `Plugin ${own(plugin, "id")}`,
      hooks: own(plugin, "hooks"),
      overrides: own(plugin, "overrides"),
    })),
    {
      label: OWN_EXTENSIONS,
      hooks: own(extensions, "hooks"),
      overrides: own(extensions, "overrides"),
    },
  ];
  for (const source of sources) {
    checkKeys(source.hooks, points.hooks, source.label);
    checkKeys(source.overrides, points.overrides, source.label);
  }
  return {
    pluginIds: plugins.map((plugin) => own(plugin, "id") ?? ""),
    hooks(point) {
      return sources.flatMap((source) =>
        toList<HookSignatures[typeof point]>(own(source.hooks, point)),
      );
    },
    overrides(point) {
      return sources.flatMap((source) =>
        toList<OverrideSignatures[typeof point]>(own(source.overrides, point)),
      );
    },
  };
}
