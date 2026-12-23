/**
 * The subset of shadcn's `registry.json` / `registry-item.json` schemas this
 * generator emits (shadcn 4.21.1, `@shadcn/registry` 0.1.0 schema module).
 */
export const SHADCN_ITEM_TYPE = {
  ui: "registry:ui",
  component: "registry:component",
  item: "registry:item",
} as const;

export type ShadcnItemType =
  (typeof SHADCN_ITEM_TYPE)[keyof typeof SHADCN_ITEM_TYPE];

/** Which kind of anbase item an entry is, so `search`/`list` callers can tell them apart. */
export const SHADCN_ITEM_CATEGORY = {
  copySource: "copy-source",
  package: "package",
} as const;

export type ShadcnItemCategory =
  (typeof SHADCN_ITEM_CATEGORY)[keyof typeof SHADCN_ITEM_CATEGORY];

export interface ShadcnRegistryFile {
  readonly path: string;
  readonly type: ShadcnItemType;
  readonly target: string;
  readonly content?: string;
}

/** What a copied-source item needs beyond its own files. */
export interface CopySourceMeta {
  /** anbase modules a project applies before the item works (`ui` always). */
  readonly anbaseModules: readonly string[];
  /** The anbase CLI line that installs the same item. */
  readonly anbaseCommand: string;
  /** Items whose files this one imports; add them in the same `shadcn add` call. */
  readonly anbaseRequires: readonly string[];
}

/** Where an import-only item's exports come from. */
export interface PackageMeta {
  readonly anbaseModules: readonly string[];
  readonly package: string;
  readonly exports: readonly string[];
}

export type ShadcnItemMeta = CopySourceMeta | PackageMeta;

export interface ShadcnRegistryItem<M extends ShadcnItemMeta = ShadcnItemMeta> {
  readonly $schema?: string;
  readonly name: string;
  readonly type: ShadcnItemType;
  readonly title: string;
  readonly description: string;
  readonly dependencies?: readonly string[];
  readonly registryDependencies?: readonly string[];
  readonly files?: readonly ShadcnRegistryFile[];
  readonly docs: string;
  readonly categories: readonly ShadcnItemCategory[];
  readonly meta: M;
}

export interface ShadcnRegistryCatalog {
  readonly $schema: string;
  readonly name: string;
  readonly homepage: string;
  readonly items: readonly ShadcnRegistryItem[];
}

/** The names one module of a package's root entry re-exports. */
export interface PackageExportGroup {
  readonly module: string;
  readonly values: readonly string[];
  readonly types: readonly string[];
}
