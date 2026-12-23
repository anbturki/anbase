import { posix } from "node:path";
import { CLI_COMMAND, COMPONENT_ACTION } from "../../contract/commands";
import { cliLine } from "../../contract/spelling";
import type { RegistrySourceItem } from "../source";
import type { RegistryFile } from "../types";
import {
  SHADCN_SCHEMA_URL,
  type ShadcnRegistryOptions,
  type TargetDirectory,
} from "./defaults";
import {
  type CopySourceMeta,
  SHADCN_ITEM_CATEGORY,
  type ShadcnRegistryFile,
  type ShadcnRegistryItem,
} from "./types";

/**
 * Comments and string or template literals, which are skipped, or a relative
 * specifier after `from`, `import` or `import(`. Scanning left to right, a
 * literal or comment is consumed whole before anything inside it can match.
 */
const RELATIVE_IMPORT = new RegExp(
  [
    String.raw`\/\/[^\n]*`,
    String.raw`\/\*[\s\S]*?\*\/`,
    String.raw`\`(?:\\.|[^\`\\])*\``,
    String.raw`(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{1,2}\/[^"'\n]+)\2`,
    String.raw`"(?:\\.|[^"\\\n])*"`,
    String.raw`'(?:\\.|[^'\\\n])*'`,
  ].join("|"),
  "g",
);

function directoryOf(
  path: string,
  directories: readonly TargetDirectory[],
): TargetDirectory | undefined {
  return directories.find(({ prefix }) => path.startsWith(prefix));
}

function knownPrefixes(directories: readonly TargetDirectory[]): string {
  return directories.map(({ prefix }) => prefix).join(", ");
}

/**
 * A relative import into another target directory only holds when the
 * project's aliases keep anbase's layout, so it becomes the alias form shadcn
 * rewrites through `components.json`. One inside the same directory stays.
 */
function aliasedImports(
  file: RegistryFile,
  own: TargetDirectory,
  directories: readonly TargetDirectory[],
): string {
  const fromDir = posix.dirname(file.target);
  return file.content.replace(
    RELATIVE_IMPORT,
    (
      match: string,
      keyword: string | undefined,
      quote: string,
      specifier: string,
    ) => {
      if (keyword === undefined) return match;
      const resolved = posix.join(fromDir, specifier);
      const reached = directoryOf(resolved, directories);
      if (!reached) {
        throw new Error(
          `"${file.target}" imports "${specifier}", outside every target directory (${knownPrefixes(directories)}).`,
        );
      }
      if (reached === own) return match;
      const aliased = `${reached.importAlias}${resolved.slice(reached.prefix.length)}`;
      return `${keyword}${quote}${aliased}${quote}`;
    },
  );
}

export function shadcnFile(
  file: RegistryFile,
  directories: readonly TargetDirectory[],
): ShadcnRegistryFile {
  const directory = directoryOf(file.target, directories);
  if (!directory) {
    throw new Error(
      `No shadcn target for "${file.target}": add its directory to the target directories (known: ${knownPrefixes(directories)}).`,
    );
  }
  const relative = file.target.slice(directory.prefix.length);
  return {
    path: file.target,
    type: directory.type,
    target: `${directory.placeholder}${relative}`,
    content: aliasedImports(file, directory, directories),
  };
}

interface DocsInput {
  readonly command: string;
  readonly modules: readonly string[];
  readonly requires: readonly string[];
}

function copySourceDocs({ command, modules, requires }: DocsInput): string {
  const addModules = modules
    .map((module) => `\`${cliLine(CLI_COMMAND.add, module)}\``)
    .join(", ");
  const lines = [
    `Copies the same files as \`${command}\`.`,
    `Apply the anbase modules it needs first: ${addModules}.`,
  ];
  if (requires.length) {
    const files = requires.map((id) => `\`${id}.json\``).join(", ");
    const pronoun = requires.length === 1 ? "it" : "them";
    lines.push(
      `Add ${files} in the same shadcn add call: this item imports from ${pronoun}.`,
    );
  }
  return lines.join(" ");
}

/** Namespaced only once the registry is served, so an unconfigured namespace is never looked up. */
function registryDependencies(
  requires: readonly string[],
  options: ShadcnRegistryOptions,
): readonly string[] | undefined {
  if (options.url === undefined) return undefined;
  return requires.map((id) => `${options.namespace}/${id}`);
}

export function copySourceItem(
  item: RegistrySourceItem,
  options: ShadcnRegistryOptions,
): ShadcnRegistryItem<CopySourceMeta> {
  const files = item.files.map((file) =>
    shadcnFile(file, options.targetDirectories),
  );
  const [first] = files;
  if (!first) throw new Error(`Registry item "${item.id}" has no files.`);
  const modules = [options.baseModule, ...(item.requiresModules ?? [])];
  const requires = item.requires ?? [];
  const command = cliLine(CLI_COMMAND.component, COMPONENT_ACTION.add, item.id);
  return {
    $schema: SHADCN_SCHEMA_URL.item,
    name: item.id,
    type: first.type,
    title: item.name,
    description: item.description,
    dependencies: item.dependencies,
    registryDependencies: registryDependencies(requires, options),
    files,
    docs: copySourceDocs({ command, modules, requires }),
    categories: [SHADCN_ITEM_CATEGORY.copySource],
    meta: {
      anbaseModules: modules,
      anbaseCommand: command,
      anbaseRequires: requires,
    },
  };
}
