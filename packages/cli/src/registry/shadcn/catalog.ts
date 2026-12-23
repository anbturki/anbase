import type { RegistrySource, RegistrySourceItem } from "../source";
import { copySourceItem } from "./copy-source";
import {
  SHADCN_CATALOG_NAME,
  SHADCN_SCHEMA_URL,
  type ShadcnRegistryOptions,
} from "./defaults";
import { resolveShadcnOptions, shadcnOptionProblems } from "./options";
import { packageItem } from "./package-item";
import type {
  PackageExportGroup,
  ShadcnRegistryCatalog,
  ShadcnRegistryItem,
} from "./types";

export interface ShadcnRegistryInput {
  readonly copySource: readonly RegistrySourceItem[];
  readonly packageExports: readonly PackageExportGroup[];
  readonly options?: Partial<ShadcnRegistryOptions>;
}

export interface ShadcnRegistry {
  readonly catalog: ShadcnRegistryCatalog;
  readonly items: readonly ShadcnRegistryItem[];
}

const JSON_INDENT = 2;

function assertUniqueNames(items: readonly ShadcnRegistryItem[]): void {
  const seen = new Set<string>([SHADCN_CATALOG_NAME]);
  for (const { name } of items) {
    if (seen.has(name)) {
      throw new Error(
        `Two shadcn registry items, or an item and the catalog, are named "${name}".`,
      );
    }
    seen.add(name);
  }
}

function assertUsableOptions(options: ShadcnRegistryOptions): void {
  const problems = shadcnOptionProblems(options);
  if (!problems.length) return;
  const listed = problems.map(({ option, message }) => `${option} ${message}`);
  throw new Error(`Invalid shadcn registry options: ${listed.join("; ")}.`);
}

/** The catalog lists items without file contents, as `shadcn build` writes it. */
function catalogEntry(item: ShadcnRegistryItem): ShadcnRegistryItem {
  const { $schema: _schema, files, ...entry } = item;
  if (!files) return entry;
  return {
    ...entry,
    files: files.map(({ content: _content, ...file }) => file),
  };
}

export function buildShadcnRegistry(
  input: ShadcnRegistryInput,
): ShadcnRegistry {
  const options = resolveShadcnOptions(input.options);
  assertUsableOptions(options);
  const items = [
    ...input.copySource.map((item) => copySourceItem(item, options)),
    ...input.packageExports.map((group) => packageItem(group, options)),
  ];
  assertUniqueNames(items);
  return {
    catalog: {
      $schema: SHADCN_SCHEMA_URL.registry,
      name: options.name,
      homepage: options.homepage,
      items: items.map(catalogEntry),
    },
    items,
  };
}

/** Every item the source lists, read through the source port. */
export async function sourceItems(
  source: RegistrySource,
): Promise<RegistrySourceItem[]> {
  const items: RegistrySourceItem[] = [];
  for (const { id } of await source.index()) {
    const item = await source.item(id);
    if (!item) throw new Error(`The registry lists "${id}" but has no item.`);
    items.push(item);
  }
  return items;
}

/** File name to file text, for the directory a registry host serves as `{name}.json`. */
export function shadcnRegistryFiles(
  registry: ShadcnRegistry,
): ReadonlyMap<string, string> {
  const text = (value: unknown) =>
    `${JSON.stringify(value, null, JSON_INDENT)}\n`;
  const files = new Map<string, string>([
    [`${SHADCN_CATALOG_NAME}.json`, text(registry.catalog)],
  ]);
  for (const item of registry.items) files.set(`${item.name}.json`, text(item));
  return files;
}
