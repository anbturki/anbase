import type { BuiltInModuleId } from "../../module-ids";
import { SHADCN_ITEM_TYPE, type ShadcnItemType } from "./types";

export const SHADCN_SCHEMA_URL = {
  registry: "https://ui.shadcn.com/schema/registry.json",
  item: "https://ui.shadcn.com/schema/registry-item.json",
} as const;

/** shadcn's `list`/`search` fetch a namespace's catalog as the item named `registry`. */
export const SHADCN_CATALOG_NAME = "registry";

/** Where `anbase component registry` writes, relative to the project; the same name the CLI package ships it under. */
export const SHADCN_REGISTRY_OUT_DIR = "registry";

/** The placeholder a hosted item URL must hold, as in `components.json`'s `registries`. */
export const SHADCN_NAME_PLACEHOLDER = "{name}";

export interface TargetDirectory {
  /** A copy-source item's target, relative to the client app. */
  readonly prefix: string;
  /** The shadcn placeholder that resolves through the project's `components.json` aliases. */
  readonly placeholder: string;
  /** The import path shadcn rewrites to the same alias, for a relative import reaching this directory from another. */
  readonly importAlias: string;
  readonly type: ShadcnItemType;
}

/** Checked in order: the first matching prefix wins, so `ui/` sits before its parent. */
export const TARGET_DIRECTORIES: readonly TargetDirectory[] = [
  {
    prefix: "src/components/ui/",
    placeholder: "@ui/",
    importAlias: "@/components/ui/",
    type: SHADCN_ITEM_TYPE.ui,
  },
  {
    prefix: "src/components/",
    placeholder: "@components/",
    importAlias: "@/components/",
    type: SHADCN_ITEM_TYPE.component,
  },
];

export interface ShadcnRegistryOptions {
  /** The `components.json` namespace a hosted registry is configured under. */
  readonly namespace: string;
  /** The catalog's `name`. */
  readonly name: string;
  /** The catalog's `homepage`. */
  readonly homepage: string;
  /**
   * Where the registry is served, with `{name}` for the item. Unset, items
   * carry no namespaced `registryDependencies`: shadcn resolves a namespace
   * nobody configured through its public index, which anyone can register.
   */
  readonly url?: string;
  /** The package whose root entry becomes import-only items. */
  readonly packageName: string;
  /** The anbase module every item needs: it installs that package and the tokens. */
  readonly baseModule: BuiltInModuleId;
  readonly targetDirectories: readonly TargetDirectory[];
}

export const SHADCN_REGISTRY_DEFAULTS: ShadcnRegistryOptions = {
  namespace: "@anbase",
  name: "anbase",
  homepage: "https://github.com/anbturki/anbase",
  packageName: "@anbase/components",
  baseModule: "ui",
  targetDirectories: TARGET_DIRECTORIES,
};
