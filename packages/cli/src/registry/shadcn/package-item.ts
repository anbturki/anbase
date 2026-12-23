import { CLI_COMMAND } from "../../contract/commands";
import { cliLine } from "../../contract/spelling";
import { SHADCN_SCHEMA_URL, type ShadcnRegistryOptions } from "./defaults";
import {
  type PackageExportGroup,
  type PackageMeta,
  SHADCN_ITEM_CATEGORY,
  SHADCN_ITEM_TYPE,
  type ShadcnRegistryItem,
} from "./types";

const RELATIVE_PREFIX = /^\.\//;

export function packageItemName(module: string): string {
  return module.replace(RELATIVE_PREFIX, "").replaceAll("/", "-");
}

function importLine(group: PackageExportGroup, packageName: string): string {
  if (group.values.length) {
    return `import { ${group.values.join(", ")} } from "${packageName}";`;
  }
  return `import type { ${group.types.join(", ")} } from "${packageName}";`;
}

/**
 * An item with no files and no dependencies: `view`/`search` show what the
 * package exports, and installing it never rewrites the version the project
 * already pins.
 */
export function packageItem(
  group: PackageExportGroup,
  options: ShadcnRegistryOptions,
): ShadcnRegistryItem<PackageMeta> {
  const name = packageItemName(group.module);
  const exports = [...group.values, ...group.types];
  const install = cliLine(CLI_COMMAND.add, options.baseModule);
  return {
    $schema: SHADCN_SCHEMA_URL.item,
    name,
    type: SHADCN_ITEM_TYPE.item,
    title: `${name} (${options.packageName})`,
    description: `${exports.join(", ")} from ${options.packageName}.`,
    docs: [
      `Nothing is copied: import it from the package, which \`${install}\` installs.`,
      importLine(group, options.packageName),
    ].join("\n"),
    categories: [SHADCN_ITEM_CATEGORY.package],
    meta: {
      anbaseModules: [options.baseModule],
      package: options.packageName,
      exports,
    },
  };
}
