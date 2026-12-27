import type { Ctx, Module } from "@anbase/scaffold";
import { DEPENDENCY_FIELDS, specName } from "@anbase/scaffold";
import { OPENNEXT_PACKAGE, WRANGLER_PACKAGE } from "./paths";

export interface ModulePackage {
  readonly name: string;
  readonly range: string;
}

/**
 * The range every module installs each external package at. One entry per package, so two
 * modules installing the same package always agree.
 */
export const EXTERNAL_PACKAGE_RANGES = {
  "@biomejs/biome": "2.5.14",
  "@elysia/openapi": "^1.4.16",
  "@elysiajs/eden": "^1.4.9",
  [OPENNEXT_PACKAGE]: "^1.20.10",
  "@polar-sh/sdk": "^1.0.2",
  "@stripe/stripe-js": "^10.0.0",
  "@tanstack/react-query": "^5.103.2",
  "@types/bun": "^1.4.2",
  "@types/node": "^26.6.2",
  "drizzle-kit": "0.31.11",
  "drizzle-orm": "^0.45.3",
  "drizzle-zod": "0.8.3",
  elysia: "^1.4.30",
  "lucide-react": "^1.48.0",
  "next-intl": "^4.14.9",
  "next-themes": "0.4.6",
  postgres: "3.4.9",
  "posthog-js": "^1.438.7",
  "posthog-node": "^5.53.0",
  "radix-ui": "^1.6.7",
  stripe: "^23.0.0",
  turbo: "^2.11.3",
  typescript: "^6.0.3",
  [WRANGLER_PACKAGE]: "^4.149.0",
  zod: "^4.6.5",
} as const satisfies Record<string, string>;

export type ExternalPackage = keyof typeof EXTERNAL_PACKAGE_RANGES;

export function isExternalPackage(name: string): name is ExternalPackage {
  return Object.hasOwn(EXTERNAL_PACKAGE_RANGES, name);
}

const DEPENDENCY_OVERRIDES = new WeakMap<Ctx, ReadonlyMap<string, string>>();

/**
 * `modules`, each recording `overrides` (`name@range`, from `--dependency`)
 * on the run's ctx before it applies, so `externalSpecs` installs each named
 * package at its override. The scaffold creates the ctx (a dry run's
 * included), so the modules are what carries the overrides to it.
 */
export function withDependencyOverrides(
  modules: readonly Module[],
  overrides: readonly string[],
): readonly Module[] {
  if (!overrides.length) return modules;
  const byName = new Map(overrides.map((entry) => [specName(entry), entry]));
  return modules.map((module) => ({
    ...module,
    async apply(ctx, answers) {
      DEPENDENCY_OVERRIDES.set(ctx, byName);
      await module.apply(ctx, answers);
    },
  }));
}

export interface ExternalModulePackage<N extends ExternalPackage>
  extends ModulePackage {
  readonly name: N;
}

/** A module's install list, each package at its range in EXTERNAL_PACKAGE_RANGES. */
export function modulePackages<const N extends ExternalPackage>(
  names: readonly N[],
): readonly ExternalModulePackage<N>[] {
  return names.map((name) => ({ name, range: EXTERNAL_PACKAGE_RANGES[name] }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Every package the workspace's package.json declares, with its range; empty when the file is missing or not JSON. */
async function declaredPackages(
  ctx: Pick<Ctx, "exists" | "read">,
  workspace: string,
): Promise<ReadonlyMap<string, unknown>> {
  const path = `${workspace}/package.json`;
  if (!(await ctx.exists(path))) return new Map();
  let pkg: unknown;
  try {
    pkg = JSON.parse(await ctx.read(path));
  } catch {
    return new Map();
  }
  if (!isRecord(pkg)) return new Map();
  const declared = DEPENDENCY_FIELDS.map((field) => pkg[field]);
  return new Map(declared.filter(isRecord).flatMap(Object.entries));
}

/** Every package `workspace`'s `package.json` declares, in any dependency field. */
export async function declaredNames(
  ctx: Pick<Ctx, "exists" | "read">,
  workspace: string,
): Promise<ReadonlySet<string>> {
  return new Set((await declaredPackages(ctx, workspace)).keys());
}

/** The range the workspace declares `name` at. */
export async function declaredRange(
  ctx: Pick<Ctx, "exists" | "read">,
  workspace: string,
  name: string,
): Promise<string | undefined> {
  const range = (await declaredPackages(ctx, workspace)).get(name);
  return typeof range === "string" ? range : undefined;
}

/**
 * `name@range` for `names` (default: the whole list) from the module's list,
 * leaving out the ones the workspace already declares: a range the project
 * chose is never moved, unless the run's `--dependency` names the package,
 * which then installs at the override.
 */
export async function externalSpecs<N extends ExternalPackage>(
  ctx: Ctx,
  workspace: string,
  list: readonly ExternalModulePackage<N>[],
  names: readonly N[] = list.map(({ name }) => name),
): Promise<string[]> {
  const declared = await declaredNames(ctx, workspace);
  const overrides = DEPENDENCY_OVERRIDES.get(ctx) ?? new Map<string, string>();
  const installs = ({ name }: ExternalModulePackage<N>) =>
    names.includes(name) && (overrides.has(name) || !declared.has(name));
  return list
    .filter(installs)
    .map(({ name, range }) => overrides.get(name) ?? `${name}@${range}`);
}
