import { describe, expect, test } from "bun:test";
import type { Manifest, Module } from "@anbase/scaffold";
import { findManifestConflicts } from "../src/commands/add";

function fakeModule(
  id: string,
  opts: { requires?: string[]; conflicts?: string[] } = {},
): Module {
  return {
    id,
    name: id,
    description: `fake ${id}`,
    category: "base",
    version: "0.0.0",
    requires: opts.requires,
    conflicts: opts.conflicts,
    apply: async () => {},
  };
}

function manifestWith(...ids: string[]): Manifest {
  const modules: Manifest["modules"] = {};
  for (const id of ids) {
    modules[id] = { version: "0.0.0", appliedAt: "2026-05-02T00:00:00.000Z" };
  }
  return {
    version: 1,
    scope: "@test",
    appName: "test",
    preset: "empty",
    createdAt: "2026-05-02T00:00:00.000Z",
    modules,
    files: {},
  };
}

describe("findManifestConflicts", () => {
  test("no conflicts when nothing in the manifest matches", () => {
    const closure = [fakeModule("a", { conflicts: ["b"] })];
    const manifest = manifestWith("c", "d");
    const resolve = (_id: string) => undefined;
    expect(findManifestConflicts(closure, manifest, resolve)).toEqual([]);
  });

  test("direction 1: newcomer declares conflict with applied module", () => {
    const closure = [fakeModule("polar", { conflicts: ["stripe"] })];
    const manifest = manifestWith("base", "stripe");
    const resolve = (id: string) =>
      id === "stripe" ? fakeModule("stripe") : undefined;
    const conflicts = findManifestConflicts(closure, manifest, resolve);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toEqual({
      adding: "polar",
      conflictsWith: "stripe",
      direction: "adding-declares",
    });
  });

  test("direction 2: applied module declares conflict with newcomer", () => {
    // stripe was applied first (and declares it conflicts with polar);
    // user now tries to add polar (which doesn't itself declare a conflict).
    const closure = [fakeModule("polar")];
    const manifest = manifestWith("base", "stripe");
    const resolve = (id: string) =>
      id === "stripe"
        ? fakeModule("stripe", { conflicts: ["polar"] })
        : undefined;
    const conflicts = findManifestConflicts(closure, manifest, resolve);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toEqual({
      adding: "polar",
      conflictsWith: "stripe",
      direction: "applied-declares",
    });
  });

  test("does not flag a newcomer conflicting with another newcomer (runner handles that)", () => {
    // Both polar and stripe are in the closure (hypothetical scenario - they
    // conflict with each other but neither is in the manifest yet). Manifest
    // conflicts is for *applied* vs newcomers; runner's checkConflicts catches
    // newcomer-vs-newcomer.
    const closure = [
      fakeModule("polar", { conflicts: ["stripe"] }),
      fakeModule("stripe", { conflicts: ["polar"] }),
    ];
    const manifest = manifestWith("base");
    const resolve = (_id: string) => undefined;
    expect(findManifestConflicts(closure, manifest, resolve)).toEqual([]);
  });

  test("does not flag conflict between an already-applied module and itself in the closure", () => {
    // Common case: closure includes a transitive require that's already
    // applied. That module is NOT a newcomer, so its self-conflicts are
    // irrelevant for this audit.
    const closure = [
      fakeModule("base"),
      fakeModule("a", { requires: ["base"] }),
    ];
    const manifest = manifestWith("base");
    const resolve = (id: string) =>
      id === "base" ? fakeModule("base", { conflicts: ["a"] }) : undefined;
    // base.conflicts says "a", a is a newcomer -> direction 2 fires.
    const conflicts = findManifestConflicts(closure, manifest, resolve);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.direction).toBe("applied-declares");
  });

  test("third-party applied modules with no resolver entry are skipped silently", () => {
    // Important: an applied module from M3.14 third-party discovery may not
    // be bundled. If we can't resolve it, we don't know its conflicts, so
    // we skip rather than guess.
    const closure = [fakeModule("polar", { conflicts: ["stripe"] })];
    const manifest = manifestWith("base", "third-party-mystery");
    const resolve = (_id: string) => undefined; // nothing resolves
    expect(findManifestConflicts(closure, manifest, resolve)).toEqual([]);
  });
});
