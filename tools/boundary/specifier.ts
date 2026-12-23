import { builtinModules } from "node:module";

const BUILTINS = new Set(builtinModules);

export function isRelative(specifier: string): boolean {
  return specifier.startsWith(".");
}

export function isRuntimeBuiltin(specifier: string): boolean {
  if (specifier.startsWith("node:") || specifier.startsWith("bun:")) {
    return true;
  }
  return specifier === "bun" || BUILTINS.has(packageNameOf(specifier));
}

export function packageNameOf(specifier: string): string {
  const segments = specifier.split("/");
  const first = segments[0] ?? specifier;
  if (!specifier.startsWith("@")) {
    return first;
  }
  const second = segments[1];
  return second === undefined ? first : `${first}/${second}`;
}

export function scopeOf(packageName: string): string | null {
  if (!packageName.startsWith("@")) {
    return null;
  }
  return packageName.split("/")[0] ?? null;
}
