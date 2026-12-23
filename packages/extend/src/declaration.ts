export const RUNGS = [
  "options",
  "adapters",
  "hooks",
  "overrides",
  "plugins",
] as const;
export type Rung = (typeof RUNGS)[number];

export const EXEMPTION_REASONS = [
  "pure-functions",
  "tooling",
  "own-plugin-system",
  "ui-contract",
] as const;
export type ExemptionReason = (typeof EXEMPTION_REASONS)[number];

export interface RungExemption {
  readonly exempt: ExemptionReason;
  readonly note: string;
}

export type RungDeclaration<T> = T | RungExemption;

export interface OptionsRung {
  /** Exported defaults tables, merged under the caller's config. */
  readonly defaults: readonly string[];
}

export interface AdapterPort {
  readonly port: string;
  /** The exported `as const` list of adapter ids, when the port has a selecting factory. */
  readonly registry?: string;
  readonly factory?: string;
}

export interface AdaptersRung {
  readonly ports: readonly AdapterPort[];
}

export interface HooksRung {
  /** Port methods the hooks surround; each `before<Op>`/`after<Op>` names one. */
  readonly operations: readonly string[];
  readonly points: readonly string[];
  /** The exported function that takes `{ hooks }`. */
  readonly entry: string;
}

export interface OverridesRung {
  readonly points: readonly string[];
  readonly entry: string;
}

export interface PluginsRung {
  readonly entry: string;
}

/** A callback option that existed before the contract; kept, never renamed. */
export interface LegacyCallback {
  readonly option: string;
  readonly entry: string;
  readonly rung: Rung;
}

/** What a package exports as `<PKG>_EXTENSION_POINTS`; `check:extensions` reads it from `dist/`. */
export interface ExtensionPointsDeclaration {
  readonly package: string;
  readonly options: RungDeclaration<OptionsRung>;
  readonly adapters: RungDeclaration<AdaptersRung>;
  readonly hooks: RungDeclaration<HooksRung>;
  readonly overrides: RungDeclaration<OverridesRung>;
  readonly plugins: RungDeclaration<PluginsRung>;
  readonly legacy?: readonly LegacyCallback[];
}

export function defineExtensionPoints<
  const Declaration extends ExtensionPointsDeclaration,
>(declaration: Declaration): Declaration {
  return declaration;
}

export function isRungExemption(value: object): value is RungExemption {
  return "exempt" in value;
}

export const EXTENSION_EXPORT_SUFFIX = {
  declaration: "_EXTENSION_POINTS",
  hooks: "_HOOK_POINTS",
  overrides: "_OVERRIDE_POINTS",
} as const;

export type ExtensionExportKind = keyof typeof EXTENSION_EXPORT_SUFFIX;
export const EXTENSION_EXPORT_KIND = {
  declaration: "declaration",
  hooks: "hooks",
  overrides: "overrides",
} as const satisfies { readonly [Kind in ExtensionExportKind]: Kind };

/** `@anbase/rate-limit` gives `RATE_LIMIT_EXTENSION_POINTS` for `declaration`. */
export function extensionExportName(
  packageName: string,
  kind: ExtensionExportKind,
): string {
  const bare = packageName.replace(/^@[^/]+\//, "");
  const constant = bare.replaceAll("-", "_").toUpperCase();
  return `${constant}${EXTENSION_EXPORT_SUFFIX[kind]}`;
}
