import { builtinModules } from "node:module";

export const RUNTIME_DEPENDENCY_FIELDS = [
  "dependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

type RuntimeDependencyField = (typeof RUNTIME_DEPENDENCY_FIELDS)[number];

export type DependencyManifest = Partial<
  Record<RuntimeDependencyField, Record<string, string>>
> & { name?: string };

const ANBASE_SCOPE = "@anbase/";

/**
 * The only `@anbase/*` specifiers a package may bundle instead of depending
 * on, by the specifier it imports. A bundled copy of a module with classes
 * (`AppError`) breaks `instanceof` across packages, so each entry must be
 * plain data: the CLI inlines `@anbase/logger/levels`, a list of level
 * names, so installing it does not install pino. `@anbase/logger` itself
 * (pino) is not allowed.
 */
export const BUNDLED_ANBASE_SPECIFIERS: Readonly<
  Record<string, readonly string[]>
> = {
  "@anbase/cli": [
    "@anbase/logger/levels",
    "@anbase/storage/cors",
    "@anbase/sent-links/forwarded-methods",
    "@anbase/resource/constants",
  ],
};

/**
 * Modules the runtime provides, never on disk to bundle: `bun`, `bun:*`
 * (Bun), `cloudflare:*` (workerd). Always external, so a package that
 * imports one builds whatever its manifest says.
 */
export const RUNTIME_EXTERNALS = ["bun", "bun:*", "cloudflare:*"] as const;

const RUNTIME_PREFIXES = ["node:", "bun:", "cloudflare:"] as const;

function runtimeDependencies(manifest: DependencyManifest): Set<string> {
  const names = new Set<string>();
  for (const field of RUNTIME_DEPENDENCY_FIELDS) {
    for (const name of Object.keys(manifest[field] ?? {})) names.add(name);
  }
  return names;
}

/**
 * `bun build --external` patterns for a plain package: the runtime's own
 * modules, and every package the consumer installs with it and its
 * subpaths. Anything else the source imports (a devDependency) is bundled,
 * so dist never imports a package the consumer does not have.
 */
export function externalPatterns(manifest: DependencyManifest): string[] {
  const dependencies = [...runtimeDependencies(manifest)]
    .sort()
    .flatMap((name) => [name, `${name}/*`]);
  return [...RUNTIME_EXTERNALS, ...dependencies];
}

const BUILTINS: ReadonlySet<string> = new Set(builtinModules);

/** The package a bare specifier names (`@scope/name/sub` -> `@scope/name`); null for a relative path or a runtime module. */
export function packageOf(specifier: string): string | null {
  const relative = specifier.startsWith(".") || specifier.startsWith("/");
  const runtime =
    RUNTIME_PREFIXES.some((prefix) => specifier.startsWith(prefix)) ||
    specifier === "bun";
  if (relative || runtime) return null;
  const segments = specifier.split("/");
  const name = specifier.startsWith("@")
    ? segments.slice(0, 2).join("/")
    : (segments[0] ?? specifier);
  return BUILTINS.has(name) ? null : name;
}

/** The part of `bun build --metafile` output this check reads. */
export interface BuildMetafile {
  inputs: Record<
    string,
    {
      imports?: readonly {
        path: string;
        original?: string;
        external?: boolean;
      }[];
    }
  >;
}

export interface BundledModules {
  /** Every package with a module inlined into the build, sorted. */
  bundled: string[];
  /** Inlined `@anbase/*` modules no allowed specifier reaches, as `<package>: <input>`. */
  refused: string[];
}

function allowedInputs(
  metafile: BuildMetafile,
  specifiers: readonly string[],
  ownerOf: (input: string) => string | null,
): Set<string> {
  const pending: string[] = [];
  for (const input of Object.values(metafile.inputs)) {
    for (const found of input.imports ?? []) {
      const viaAllowed =
        found.original !== undefined && specifiers.includes(found.original);
      if (viaAllowed && !found.external) pending.push(found.path);
    }
  }
  const allowed = new Set<string>();
  // An allowed entry's own chunks come with it, never another package's.
  while (pending.length) {
    const path = pending.pop();
    if (path === undefined || allowed.has(path)) continue;
    allowed.add(path);
    const owner = ownerOf(path);
    for (const found of metafile.inputs[path]?.imports ?? []) {
      if (!found.external && ownerOf(found.path) === owner) {
        pending.push(found.path);
      }
    }
  }
  return allowed;
}

/**
 * Decided from the bundler's real module graph, so a devDependency that
 * re-exports an `@anbase/*` package, or a dynamic import, is caught too.
 * `ownerOf` names the package an input file belongs to (null for none).
 */
export function bundledModules(
  manifest: DependencyManifest,
  metafile: BuildMetafile,
  ownerOf: (input: string) => string | null,
): BundledModules {
  const self = manifest.name;
  const specifiers = BUNDLED_ANBASE_SPECIFIERS[self ?? ""] ?? [];
  const allowed = allowedInputs(metafile, specifiers, ownerOf);
  const bundled = new Set<string>();
  const refused: string[] = [];
  for (const path of Object.keys(metafile.inputs)) {
    const owner = ownerOf(path);
    if (owner === null || owner === self) continue;
    bundled.add(owner);
    if (owner.startsWith(ANBASE_SCOPE) && !allowed.has(path)) {
      refused.push(`${owner}: ${path}`);
    }
  }
  return { bundled: [...bundled].sort(), refused: refused.sort() };
}
