import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx } from "../src/ctx";
import { readManifest } from "../src/manifest";
import type { Module } from "../src/module";
import {
  ConflictError,
  CycleError,
  MissingDependencyError,
  ModuleApplyError,
  ModuleHookError,
  ModuleObservesMissingError,
  revert,
  run,
  topoSort,
} from "../src/runner";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-runner-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function makeModule(id: string, opts: Partial<Module> = {}): Module {
  return {
    id,
    name: id,
    description: "",
    category: "base",
    version: "0.1.0",
    async apply() {},
    ...opts,
  };
}

describe("runner", () => {
  test("topoSort orders dependencies before dependents", () => {
    const a = makeModule("a");
    const b = makeModule("b", { requires: ["a"] });
    const c = makeModule("c", { requires: ["b"] });
    const order = topoSort([c, a, b]).map((m) => m.id);
    expect(order).toEqual(["a", "b", "c"]);
  });

  test("topoSort detects cycles", () => {
    const a = makeModule("a", { requires: ["b"] });
    const b = makeModule("b", { requires: ["a"] });
    expect(() => topoSort([a, b])).toThrow(CycleError);
  });

  test("run rejects modules with missing dependencies", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    const a = makeModule("a", { requires: ["missing"] });
    await expect(run(ctx, [a])).rejects.toThrow(MissingDependencyError);
  });

  test("run rejects conflicting modules", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    const a = makeModule("a", { conflicts: ["b"] });
    const b = makeModule("b");
    await expect(run(ctx, [a, b])).rejects.toThrow(ConflictError);
  });

  test("run applies modules in dependency order and persists the manifest", async () => {
    const applied: string[] = [];
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    const a = makeModule("a", {
      async apply() {
        applied.push("a");
      },
    });
    const b = makeModule("b", {
      requires: ["a"],
      async apply() {
        applied.push("b");
      },
    });
    await run(ctx, [b, a]);
    expect(applied).toEqual(["a", "b"]);
    expect(ctx.manifest.modules.a?.version).toBe("0.1.0");
    expect(ctx.manifest.modules.b?.version).toBe("0.1.0");
  });

  test("topoSort handles fan-out: one module depending on multiple", () => {
    // Mirrors the real `module-eden` shape: depends on base + backend + client.
    const base = makeModule("base");
    const backend = makeModule("backend", { requires: ["base"] });
    const client = makeModule("client", { requires: ["base"] });
    const eden = makeModule("eden", {
      requires: ["base", "backend", "client"],
    });
    const order = topoSort([eden, client, backend, base]).map((m) => m.id);
    expect(order[0]).toBe("base");
    expect(order.indexOf("backend")).toBeLessThan(order.indexOf("eden"));
    expect(order.indexOf("client")).toBeLessThan(order.indexOf("eden"));
    expect(order.at(-1)).toBe("eden");
  });

  test("skipApplied bypasses modules already in the manifest", async () => {
    const applied: string[] = [];
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    ctx.manifest.modules.a = {
      version: "0.1.0",
      appliedAt: new Date().toISOString(),
    };
    const a = makeModule("a", {
      async apply() {
        applied.push("a");
      },
    });
    const b = makeModule("b", {
      requires: ["a"],
      async apply() {
        applied.push("b");
      },
    });
    await run(ctx, [a, b], { skipApplied: true });
    expect(applied).toEqual(["b"]);
  });

  test("forceIds re-applies the named modules even when skipApplied is true", async () => {
    // The contract for `anbase add --force <X>`: re-apply X (already applied),
    // skip its already-applied requires (not forced).
    const applied: string[] = [];
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    const now = new Date().toISOString();
    ctx.manifest.modules.a = { version: "0.1.0", appliedAt: now };
    ctx.manifest.modules.b = { version: "0.1.0", appliedAt: now };
    const a = makeModule("a", {
      async apply() {
        applied.push("a");
      },
    });
    const b = makeModule("b", {
      requires: ["a"],
      async apply() {
        applied.push("b");
      },
    });
    await run(ctx, [a, b], { skipApplied: true, forceIds: new Set(["b"]) });
    expect(applied).toEqual(["b"]);
  });

  test("forceIds re-uses recorded answers from the manifest (no re-prompt)", async () => {
    // A forced re-apply must not call prompt() again; the wizard ran once
    // already and the answers in the manifest are ground truth.
    let promptCalls = 0;
    const seenAnswers: Record<string, unknown> = {};
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    ctx.manifest.modules.a = {
      version: "0.1.0",
      appliedAt: new Date().toISOString(),
      answers: { region: "us-east-1" },
    };
    const a = makeModule("a", {
      async prompt() {
        promptCalls++;
        return { region: "fresh-prompt-value" };
      },
      async apply(_ctx, answers) {
        seenAnswers.a = answers;
      },
    });
    await run(ctx, [a], { skipApplied: true, forceIds: new Set(["a"]) });
    expect(promptCalls).toBe(0);
    expect(seenAnswers.a).toEqual({ region: "us-east-1" });
  });

  test("apply failure wraps the original error in ModuleApplyError", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    const a = makeModule("a", {
      async apply() {
        throw new Error("disk full");
      },
    });
    let caught: unknown;
    try {
      await run(ctx, [a]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ModuleApplyError);
    const wrapped = caught as ModuleApplyError;
    expect(wrapped.moduleId).toBe("a");
    expect(wrapped.version).toBe("0.1.0");
    expect((wrapped.cause as Error).message).toBe("disk full");
    expect(wrapped.message).toContain("disk full");
  });

  test("partial-failure recovery: manifest persists modules that succeeded before the failure", async () => {
    // a -> b -> c. b throws on the first run. The manifest must record `a`
    // (succeeded) but not `b` (threw) or `c` (never reached).
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    let bShouldFail = true;
    const a = makeModule("a");
    const b = makeModule("b", {
      requires: ["a"],
      async apply() {
        if (bShouldFail) throw new Error("flaky network");
      },
    });
    const c = makeModule("c", { requires: ["b"] });

    await expect(run(ctx, [a, b, c])).rejects.toBeInstanceOf(ModuleApplyError);

    // The on-disk manifest reflects what completed. Re-read from disk to
    // confirm the runner persisted it (not just the in-memory ctx.manifest).
    const persisted = await readManifest(dir);
    if (persisted === null)
      throw new Error("manifest was not persisted on partial failure");
    expect(persisted.modules).toHaveProperty("a");
    expect(persisted.modules).not.toHaveProperty("b");
    expect(persisted.modules).not.toHaveProperty("c");

    // Resume: fix the underlying issue, re-run with skipApplied, runner picks
    // up at b and continues through c.
    bShouldFail = false;
    await run(ctx, [a, b, c], { skipApplied: true });
    const final = await readManifest(dir);
    if (final === null) throw new Error("manifest disappeared after resume");
    expect(Object.keys(final.modules).sort()).toEqual(["a", "b", "c"]);
  });

  test("ModuleApplyError.appliedThisRun names every module this run committed before the failure", async () => {
    // a -> b -> c -> d, d fails. a and b apply and persist; c is the target
    // that actually failed and must not appear in appliedThisRun; the message
    // this feeds the CLI must say the tree moved even though the user only
    // asked for "d".
    const ctx = await createCtx({
      cwd: dir,
      scope: "@x",
      appName: "x",
      preset: "empty",
    });
    const a = makeModule("a");
    const b = makeModule("b", { requires: ["a"] });
    const c = makeModule("c", {
      requires: ["b"],
      async apply() {
        throw new Error("network unreachable");
      },
    });

    let caught: unknown;
    try {
      await run(ctx, [a, b, c]);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ModuleApplyError);
    const wrapped = caught as ModuleApplyError;
    expect(wrapped.moduleId).toBe("c");
    expect(wrapped.appliedThisRun).toEqual(["a", "b"]);
  });
});

describe("sibling hooks", () => {
  async function makeCtx() {
    return createCtx({ cwd: dir, scope: "@x", appName: "x", preset: "empty" });
  }

  function recorder() {
    const seen: string[] = [];
    return {
      seen,
      observer(id: string, observes: readonly string[]): Module {
        return makeModule(id, {
          observes,
          async onSiblingApplied(_ctx, sibling) {
            seen.push(`+${id}<-${sibling.id}@${sibling.version}`);
          },
          async onSiblingReverted(_ctx, sibling) {
            seen.push(`-${id}<-${sibling.id}`);
          },
          async revert() {},
        });
      },
    };
  }

  test("observer applied first still reacts when the sibling lands", async () => {
    const ctx = await makeCtx();
    const r = recorder();
    // topoSort keeps input order for unrelated modules, so the observer is
    // applied before the module it watches: the inbound direction.
    await run(ctx, [r.observer("watcher", ["target"]), makeModule("target")]);
    expect(r.seen).toEqual(["+watcher<-target@0.1.0"]);
  });

  test("observer applied last reacts to a sibling already on disk", async () => {
    const ctx = await makeCtx();
    const r = recorder();
    await run(ctx, [makeModule("target")]);

    const ctx2 = await makeCtx();
    await run(ctx2, [r.observer("watcher", ["target"])], { skipApplied: true });
    expect(r.seen).toEqual(["+watcher<-target@0.1.0"]);
  });

  test("a sibling that never lands fires nothing", async () => {
    const ctx = await makeCtx();
    const r = recorder();
    await run(ctx, [r.observer("watcher", ["absent"])]);
    expect(r.seen).toEqual([]);
  });

  test("hooks fire exactly once per pair, not once per module in the run", async () => {
    const ctx = await makeCtx();
    const r = recorder();
    await run(ctx, [
      r.observer("watcher", ["target"]),
      makeModule("target"),
      makeModule("bystander"),
    ]);
    expect(r.seen).toEqual(["+watcher<-target@0.1.0"]);
  });

  test("an observer applied in an earlier run is found via resolveModule", async () => {
    const ctx = await makeCtx();
    const r = recorder();
    const watcher = r.observer("watcher", ["target"]);
    await run(ctx, [watcher]);
    r.seen.length = 0;

    // The second run does not include the watcher at all - only the resolver
    // can supply its definition, which is the `anbase add` path.
    const ctx2 = await makeCtx();
    await run(ctx2, [makeModule("target")], {
      skipApplied: true,
      resolveModule: (id) => (id === "watcher" ? watcher : undefined),
    });
    expect(r.seen).toEqual(["+watcher<-target@0.1.0"]);
  });

  test("without a resolver an earlier-run observer is skipped, not crashed", async () => {
    const ctx = await makeCtx();
    const r = recorder();
    await run(ctx, [r.observer("watcher", ["target"])]);
    r.seen.length = 0;

    const ctx2 = await makeCtx();
    await run(ctx2, [makeModule("target")], { skipApplied: true });
    expect(r.seen).toEqual([]);
  });

  test("removing a sibling unwires its observers first", async () => {
    const ctx = await makeCtx();
    const r = recorder();
    const watcher = r.observer("watcher", ["target"]);
    const target = makeModule("target", {
      async revert() {
        r.seen.push("target.revert");
      },
    });
    await run(ctx, [watcher, target]);
    r.seen.length = 0;

    await revert(ctx, target, {
      resolveModule: (id) => (id === "watcher" ? watcher : undefined),
    });
    expect(r.seen).toEqual(["-watcher<-target", "target.revert"]);
  });

  test("a throwing hook surfaces as ModuleHookError naming both modules", async () => {
    const ctx = await makeCtx();
    const watcher = makeModule("watcher", {
      observes: ["target"],
      async onSiblingApplied() {
        throw new Error("wiring blew up");
      },
    });
    const run1 = run(ctx, [watcher, makeModule("target")]);
    await expect(run1).rejects.toThrow(ModuleHookError);
    await expect(run1).rejects.toThrow(
      'Module "watcher" failed in onSiblingApplied for sibling "target": wiring blew up',
    );
  });

  test("a hook with no observes entry is refused before anything applies", async () => {
    const ctx = await makeCtx();
    let applied = false;
    const broken = makeModule("broken", {
      async apply() {
        applied = true;
      },
      async onSiblingApplied() {},
    });
    await expect(run(ctx, [broken])).rejects.toThrow(
      ModuleObservesMissingError,
    );
    expect(applied).toBe(false);
  });
});
