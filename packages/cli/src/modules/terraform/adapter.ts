import type { ImportTarget } from "./imports";
import type { RootParts } from "./parts";
import type { EnvironmentPlan, TerraformPlan } from "./plan";
import type { TerraformSettings } from "./settings";

export interface ProviderSpec {
  readonly source: string;
  readonly version: string;
}

export type ProviderSpecs = Readonly<Record<string, ProviderSpec>>;

/** A `region` answer target an adapter reads, with the values it takes (undefined: any region id). */
export type RegionTargets = Readonly<
  Record<string, readonly string[] | undefined>
>;

/** What an adapter adds to one environment root. */
export interface RootContribution {
  readonly parts: RootParts;
  /** The parts (resource groups) it rendered, as ids its owner knows. */
  readonly rendered: readonly string[];
  readonly warnings: readonly string[];
}

/** Separates a part from one instance of it, e.g. `workers/<worker name>`: each instance is its own module call. */
export const PART_INSTANCE_SEPARATOR = "/";

/** The part an id names, without its instance. */
export function partBase(part: string): string {
  const separator = part.indexOf(PART_INSTANCE_SEPARATOR);
  return separator === -1 ? part : part.slice(0, separator);
}

/** The instance an id names, if any. */
export function partInstance(part: string): string | undefined {
  const separator = part.indexOf(PART_INSTANCE_SEPARATOR);
  return separator === -1 ? undefined : part.slice(separator + 1);
}

/**
 * An adapter that renders parts of an environment root. When a part's
 * resources leave the config, its provider configuration must stay until
 * they are destroyed, or the next plan cannot reach them.
 */
export interface PartOwner {
  /** Part ids, unique across every adapter; a rendered id may add an instance (`<part>/<instance>`). */
  readonly parts: readonly string[];
  readonly providers: ProviderSpecs;
  readonly regionTargets: RegionTargets;
  /** The module call a part's resources live under. */
  moduleOf(part: string): string;
  /** Whether a kept part may be destroyed where the root renders `rendered`: false when destroying needs something the root no longer has. */
  destroyable(part: string, rendered: ReadonlySet<string>): boolean;
  /** What a root keeps for a part it no longer renders: providers, their configuration and variables. */
  retained(
    settings: TerraformSettings,
    environment: EnvironmentPlan,
    part: string,
    rendered: ReadonlySet<string>,
  ): RootParts;
  /** bash snippets `bin/tf` runs before terraform, using its `key`/`has_key`/`require_key` helpers; a snippet two adapters share is run once. */
  tfEnvironment(settings: TerraformSettings): readonly string[];
  /** The import block that adopts a rendered part's existing resource. Throws when the entry lacks an id the part needs, or gives one it does not take. */
  importTarget(
    plan: TerraformPlan,
    environment: EnvironmentPlan,
    part: string,
    id: string | undefined,
  ): ImportTarget;
}

/** What an adapter adds to the bootstrap root, and how its secrets reach the keys dir. */
export interface BootstrapContribution {
  readonly parts: RootParts;
  /** bash for `bin/write-token-keys`, using its `write_key`, `key_name` and `upper` helpers and `$outputs`. */
  readonly keyScript: string;
  /** Outputs that must be in bootstrap's state before `keyScript` can run. */
  readonly secretOutputs: readonly string[];
  /** The `bootstrapImports` entries it adopts, by entry. */
  readonly imports: ReadonlyMap<string, ImportTarget>;
}

/** A root output another module's answer takes, one value per Worker target. */
export interface SyncedOutput {
  /** `<module>.<answer>`. */
  readonly answer: string;
  readonly output: string;
}

/** Which environments render each part. */
export type RenderedParts = ReadonlyMap<string, ReadonlySet<string>>;
