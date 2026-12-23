import {
  attr,
  block,
  expr,
  type HclBlock,
  type HclItem,
  hclFile,
  obj,
  sections,
} from "./hcl";
import type { TerraformSettings } from "./settings";

/** What an adapter adds to one Terraform root; roots are built by merging them. */
export interface RootParts {
  readonly providers: readonly string[];
  readonly providerBlocks: readonly HclItem[];
  readonly variables: readonly HclItem[];
  readonly main: readonly HclItem[];
  readonly outputs: readonly HclItem[];
  /** Further files of the root by name, e.g. `tokens.tf`. */
  readonly files?: Readonly<Record<string, readonly HclItem[]>>;
}

export const NO_PARTS: RootParts = {
  providers: [],
  providerBlocks: [],
  variables: [],
  main: [],
  outputs: [],
};

/** Files by path relative to the Terraform directory. */
export type TreeFiles = Map<string, string>;

function blockKey(item: HclBlock): string {
  const alias = item.body.find(
    (entry) => entry.kind === "attribute" && entry.key === "alias",
  );
  const aliasValue = alias?.kind === "attribute" ? String(alias.value) : "";
  return [item.type, ...item.labels, aliasValue].join(" ");
}

// Two adapters can need the same variable or provider (the account id, the
// root token); a block with a type, labels and alias already declared is
// dropped, with the comments written right above it. Resources, module calls
// and removed blocks are never merged this way.
function dedupe(lists: readonly (readonly HclItem[])[]): HclItem[] {
  const out: HclItem[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    let pending: HclItem[] = [];
    for (const item of list) {
      if (item.kind === "comment") {
        pending.push(item);
        continue;
      }
      if (item.kind === "block") {
        const key = blockKey(item);
        if (!seen.has(key)) out.push(...pending, item);
        seen.add(key);
        pending = [];
        continue;
      }
      out.push(...pending, item);
      pending = [];
    }
    out.push(...pending);
  }
  return out;
}

function mergeFiles(
  parts: readonly RootParts[],
): Record<string, readonly HclItem[]> {
  const names = new Set(parts.flatMap((part) => Object.keys(part.files ?? {})));
  const files: Record<string, readonly HclItem[]> = {};
  for (const name of names) {
    files[name] = parts.flatMap((part) => part.files?.[name] ?? []);
  }
  return files;
}

export function mergeParts(...parts: readonly RootParts[]): RootParts {
  return {
    providers: [...new Set(parts.flatMap((part) => part.providers))].sort(),
    providerBlocks: dedupe(parts.map((part) => part.providerBlocks)),
    variables: dedupe(parts.map((part) => part.variables)),
    main: parts.flatMap((part) => part.main),
    outputs: parts.flatMap((part) => part.outputs),
    files: mergeFiles(parts),
  };
}

export function isEmptyParts(parts: RootParts): boolean {
  return !parts.providers.length && !parts.main.length;
}

export function requiredProviders(
  settings: TerraformSettings,
  providers: readonly string[],
): HclBlock {
  return block(
    "required_providers",
    [],
    providers.map((provider) => {
      const spec = settings.providers[provider];
      if (spec === undefined) {
        throw new Error(
          `terraform: no source or version for provider ${provider}.`,
        );
      }
      return attr(
        provider,
        obj([attr("source", spec.source), attr("version", spec.version)]),
      );
    }),
  );
}

function versionsFile(
  settings: TerraformSettings,
  parts: RootParts,
  backend: HclBlock | undefined,
): string {
  const terraform = block(
    "terraform",
    [],
    sections(
      [attr("required_version", settings.terraformVersion)],
      [requiredProviders(settings, parts.providers)],
      backend === undefined ? [] : [backend],
    ),
  );
  return hclFile([terraform]);
}

/** A root's files, each written only when it has something in it. */
export function rootFiles(
  settings: TerraformSettings,
  root: string,
  parts: RootParts,
  backend: HclBlock | undefined,
): TreeFiles {
  const files: TreeFiles = new Map();
  files.set(`${root}/versions.tf`, versionsFile(settings, parts, backend));
  const contents: readonly (readonly [string, readonly HclItem[]])[] = [
    ["providers.tf", parts.providerBlocks],
    ["variables.tf", parts.variables],
    ["main.tf", parts.main],
    ["outputs.tf", parts.outputs],
    ...Object.entries(parts.files ?? {}),
  ];
  for (const [name, items] of contents) {
    if (items.length) files.set(`${root}/${name}`, hclFile(items));
  }
  return files;
}

/** A child module's `versions.tf`: the providers it uses, sourced and constrained like the roots. */
export function moduleVersionsFile(
  settings: TerraformSettings,
  providers: readonly string[],
): string {
  return hclFile([
    block("terraform", [], [requiredProviders(settings, providers)]),
  ]);
}

/** A child module's source as an environment root reaches it. */
export function moduleSource(
  settings: TerraformSettings,
  moduleDir: string,
): string {
  const depth = settings.envsDir.split("/").length + 1;
  return `${"../".repeat(depth)}${moduleDir}`;
}

// A lifecycle block takes no variable, so a guarded module and its unguarded
// twin are two directories; switching between them keeps every address.
export function guardedModuleDir(
  base: string,
  preventDestroy: boolean,
): string {
  return preventDestroy ? base : `${base}-destroyable`;
}

export interface VariableOptions {
  readonly sensitive?: boolean;
  readonly ephemeral?: boolean;
  /** Defaults to null, which leaves the attribute it feeds to the provider. */
  readonly optional?: boolean;
}

const NULL = expr("null");

/** `type` is a Terraform type expression, written as it is. */
export function variable(
  name: string,
  description: string,
  type: string,
  options: VariableOptions = {},
): HclBlock {
  return block(
    "variable",
    [name],
    [
      attr("description", description),
      attr("type", expr(type)),
      attr("default", options.optional ? NULL : undefined),
      attr("sensitive", options.sensitive),
      attr("ephemeral", options.ephemeral),
    ],
  );
}

export function output(
  name: string,
  value: string,
  sensitive?: boolean,
): HclBlock {
  return block(
    "output",
    [name],
    [attr("value", expr(value)), attr("sensitive", sensitive)],
  );
}

/** A child module call: its source, the provider it is given, then its arguments. */
export function moduleCall(
  name: string,
  source: string,
  providers: HclItem | undefined,
  args: readonly HclItem[],
): HclBlock {
  return block(
    "module",
    [name],
    sections(
      [attr("source", source)],
      providers === undefined ? [] : [providers],
      args,
    ),
  );
}
