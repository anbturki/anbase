import type { RegistryFile } from "../types";

/**
 * Only "local" today - the registry is bundled in `@anbase/cli`'s own
 * `src/registry/items/`. A fetched adapter (an `@anbase/registry` npm
 * package published to npm, or a self-hosted HTTP endpoint) is a
 * pure add later: a new file here plus one line at the selection edge in
 * `./index.ts`, no change to `commands/component.ts`.
 */
export const REGISTRY_SOURCE_KINDS = ["local"] as const;

export type RegistrySourceKind = (typeof REGISTRY_SOURCE_KINDS)[number];

export interface RegistryIndexEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

/**
 * Mirrors `RegistryItem`, but `id` is a plain `string`: a port can't assume
 * its data is the local adapter's compile-time closed set, and locking it to
 * `RegistryItemId` here would leak that adapter's constraint into every
 * future one.
 */
export interface RegistrySourceItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly dependencies: readonly string[];
  /** Other item ids this one's copied source imports from - see `RegistryItem.requires`. */
  readonly requires?: readonly string[];
  /** CLI modules beyond `ui` this item needs applied - see `RegistryItem.requiresModules`. */
  readonly requiresModules?: readonly string[];
  readonly files: readonly RegistryFile[];
}

export interface RegistrySource {
  readonly kind: RegistrySourceKind;
  index(): Promise<readonly RegistryIndexEntry[]>;
  item(id: string): Promise<RegistrySourceItem | undefined>;
}
