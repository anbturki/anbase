import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import {
  type Ctx,
  createCtx,
  createLogger,
  run,
  specName,
} from "@anbase/scaffold";
import ts from "typescript";
import cliManifest from "../package.json";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import {
  EXTERNAL_PACKAGE_RANGES,
  externalSpecs,
  modulePackages,
} from "../src/modules/external-packages";
import { MODULE_THIRD_PARTY } from "../src/modules/third-party";
import { PRESETS } from "../src/presets";
import { REGISTRY_DEPENDENCY_SPECS } from "../src/registry/dependency-specs";
import { openNextClientCtx } from "./support/opennext-client";

const MODULES_DIR = resolve(import.meta.dir, "../src/modules");
const INSTALL_METHODS = new Set(["bunAdd", "bunAddDev"]);
// Each builds a spec from a version table or an exported module list.
const SPEC_CALLS = new Set([
  "anbaseSpec",
  "workspaceSpec",
  "betterAuthSpec",
  "containersSpec",
]);
const LIST_CALL = "externalSpecs";
const LOCKSTEP_CALL = "addLockstepPlugins";
const LOCKSTEP_WITH = "with";
// addLockstepPlugins builds `specs` from lockstepSpec (AUTH_MODULE_EXTERNAL_PACKAGES)
// and `others` from its callers' `with`, which the scan checks at each call.
const TRUSTED_SPREADS: Readonly<Record<string, readonly string[]>> = {
  "auth/better-auth-lockstep.ts": ["specs", "others"],
};

async function moduleSourceFiles(dir = MODULES_DIR): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await moduleSourceFiles(path)));
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      files.push(path);
    }
  }
  return files;
}

function unwrap(node: ts.Expression): ts.Expression {
  if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node)) {
    return unwrap(node.expression);
  }
  return node;
}

function calleeName(node: ts.Expression): string | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  return ts.isIdentifier(node.expression) ? node.expression.text : undefined;
}

/** Every bunAdd/bunAddDev package spec in `source` that comes from neither a version table nor an exported list. */
function untrackedInstalls(file: string, source: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const initializers = new Map<string, ts.Expression>();
  const offenders: string[] = [];
  const trusted = TRUSTED_SPREADS[file] ?? [];

  const collect = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      initializers.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);

  const offend = (node: ts.Node): void => {
    offenders.push(`${file}: ${node.getText(sf)}`);
  };

  const checkList = (node: ts.Expression): void => {
    const list = unwrap(node);
    if (!ts.isArrayLiteralExpression(list)) {
      checkProducer(list);
      return;
    }
    for (const element of list.elements) {
      if (ts.isSpreadElement(element)) {
        checkProducer(unwrap(element.expression));
      } else if (!SPEC_CALLS.has(calleeName(unwrap(element)) ?? "")) {
        offend(element);
      }
    }
  };

  const checkProducer = (node: ts.Expression): void => {
    if (calleeName(node) === LIST_CALL) return;
    if (ts.isIdentifier(node)) {
      if (trusted.includes(node.text)) return;
      const initializer = initializers.get(node.text);
      if (initializer !== undefined) {
        checkList(initializer);
        return;
      }
    }
    offend(node);
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      INSTALL_METHODS.has(node.expression.name.text)
    ) {
      const packages = node.arguments[1];
      if (packages !== undefined) checkList(packages);
    }
    if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === LOCKSTEP_WITH &&
      source.includes(`${LOCKSTEP_CALL}(`)
    ) {
      checkList(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return offenders;
}

function registeredNames(): Set<string> {
  return new Set(
    MODULE_THIRD_PARTY.flatMap(({ packages }) =>
      (packages ?? []).map(({ name }) => name),
    ),
  );
}

describe("external packages a module installs", () => {
  test("every bunAdd spec comes from anbaseSpec, workspaceSpec or an exported module list", async () => {
    const offenders: string[] = [];
    for (const path of await moduleSourceFiles()) {
      const file = relative(MODULES_DIR, path);
      offenders.push(...untrackedInstalls(file, await Bun.file(path).text()));
    }
    expect(offenders).toEqual([]);
  });

  test("the scan catches bare names, pinned literals and untraced lists", () => {
    const source = `
      async function apply(ctx) {
        const external = await externalSpecs(ctx, dir, LIST);
        const loose = ["zod"];
        await ctx.bunAdd(dir, [anbaseSpec("@anbase/env"), "zod", ...external]);
        await ctx.bunAddDev(".", ["@biomejs/biome@" + BIOME_VERSION]);
        await ctx.bunAdd(dir, [WRANGLER_PACKAGE]);
        await ctx.bunAdd(dir, loose);
        await ctx.bunAdd(dir, await externalSpecs(ctx, dir, LIST));
      }`;
    expect(untrackedInstalls("x/index.ts", source)).toEqual([
      'x/index.ts: "zod"',
      'x/index.ts: "@biomejs/biome@" + BIOME_VERSION',
      "x/index.ts: WRANGLER_PACKAGE",
      'x/index.ts: "zod"',
    ]);
  });

  test("the scan checks the specs a lockstep call adds alongside its plugins", () => {
    const source = `
      const auth = [anbaseSpec("@anbase/auth"), "zod"];
      await addLockstepPlugins(ctx, [{ workspace: dir, plugins: [], with: auth }]);`;
    expect(untrackedInstalls("auth/x.ts", source)).toEqual([
      'auth/x.ts: "zod"',
    ]);
  });

  test("every MODULE_THIRD_PARTY entry with a packages key holds a real array", () => {
    for (const entry of MODULE_THIRD_PARTY) {
      if ("packages" in entry) expect(Array.isArray(entry.packages)).toBe(true);
    }
  });

  test("every exported *_EXTERNAL_PACKAGES list is in MODULE_THIRD_PARTY", async () => {
    const registered = new Set(
      MODULE_THIRD_PARTY.flatMap(({ packages }) =>
        packages === undefined ? [] : [packages],
      ),
    );
    const missing: string[] = [];
    for (const path of await moduleSourceFiles()) {
      const exports: Record<string, unknown> = await import(path);
      for (const [name, value] of Object.entries(exports)) {
        if (!name.endsWith("_EXTERNAL_PACKAGES")) continue;
        const listed = [...registered].some((list) => list === value);
        if (!listed) missing.push(`${relative(MODULES_DIR, path)}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test("a package has one range across every module that installs it", () => {
    const shared = new Map<string, string>(
      Object.entries(EXTERNAL_PACKAGE_RANGES),
    );
    const drifted = MODULE_THIRD_PARTY.flatMap(({ module, packages }) =>
      (packages ?? []).flatMap(({ name, range }) => {
        const tableRange = shared.get(name);
        if (tableRange === undefined || tableRange === range) return [];
        return [`${module}: ${name}@${range}`];
      }),
    );
    expect(drifted).toEqual([]);
  });

  test("a registry component installs a module's package at the module range", () => {
    const shared = new Map<string, string>(
      Object.entries(EXTERNAL_PACKAGE_RANGES),
    );
    const drifted = Object.entries(REGISTRY_DEPENDENCY_SPECS).flatMap(
      ([key, { name, range }]) => {
        const tableRange = shared.get(name);
        if (tableRange === undefined || tableRange === range) return [];
        return [`REGISTRY_DEPENDENCY_SPECS.${key}: ${name}@${range}`];
      },
    );
    expect(drifted).toEqual([]);
  });

  test("a registry component is tested against the range it installs", () => {
    const tested = new Map<string, string>(
      Object.entries(cliManifest.devDependencies),
    );
    const drifted = Object.entries(REGISTRY_DEPENDENCY_SPECS).flatMap(
      ([key, { name, range }]) => {
        const testedRange = tested.get(name);
        if (testedRange === undefined || testedRange === range) return [];
        return [
          `REGISTRY_DEPENDENCY_SPECS.${key}: ${name}@${range}, devDependency ${testedRange}`,
        ];
      },
    );
    expect(drifted).toEqual([]);
    expect(tested.get(REGISTRY_DEPENDENCY_SPECS.baseUiReact.name)).toBe(
      REGISTRY_DEPENDENCY_SPECS.baseUiReact.range,
    );
  });
});

describe("externalSpecs", () => {
  let dir: string;
  let ctx: Ctx;
  const LIST = modulePackages(["zod", "posthog-node"]);

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-external-"));
    ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "render",
      log: createLogger({ quiet: true }),
    });
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("installs the whole list at its ranges by default", async () => {
    expect(await externalSpecs(ctx, "apps/backend", LIST)).toEqual([
      `zod@${EXTERNAL_PACKAGE_RANGES.zod}`,
      `posthog-node@${EXTERNAL_PACKAGE_RANGES["posthog-node"]}`,
    ]);
  });

  test("installs only the names asked for", async () => {
    expect(
      await externalSpecs(ctx, "apps/backend", LIST, ["posthog-node"]),
    ).toEqual([`posthog-node@${EXTERNAL_PACKAGE_RANGES["posthog-node"]}`]);
  });

  test("leaves out a package the workspace already declares, in any field", async () => {
    mkdirSync(join(dir, "apps/backend"), { recursive: true });
    writeFileSync(
      join(dir, "apps/backend/package.json"),
      JSON.stringify({ devDependencies: { zod: "^4.9.0" } }),
    );
    expect(await externalSpecs(ctx, "apps/backend", LIST)).toEqual([
      `posthog-node@${EXTERNAL_PACKAGE_RANGES["posthog-node"]}`,
    ]);
  });
});

describe("what built-in modules install in a render", () => {
  const EXTRAS: readonly BuiltInModuleId[] = [
    "turborepo",
    "cache",
    "storage",
    "email",
    "posthog",
    "audit",
    "cloudflare-workers",
    "backend-workers",
  ];
  const PAYMENTS: BuiltInModuleId[] = ["stripe", "polar"];
  let dir = "";

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test.each(PAYMENTS)(
    "every external spec with %s is name@range from a registered list",
    async (payments) => {
      const rendered = await openNextClientCtx("anbase-cli-external-render-");
      dir = rendered.dir;
      const { ctx } = rendered;
      await run(
        ctx,
        modulesByIds([...PRESETS.full.modules, ...EXTRAS, payments]),
      );
      const specs = ctx.recorded
        .filter(({ cmd, args }) => cmd === "bun" && args[0] === "add")
        .flatMap(({ args }) => args.slice(1))
        .filter((arg) => !arg.startsWith("-") && !arg.startsWith("@anbase/"))
        .filter((spec) => !spec.includes("@workspace:"));
      const allowed = new Set(
        MODULE_THIRD_PARTY.flatMap(({ packages }) =>
          (packages ?? []).map(({ name, range }) => `${name}@${range}`),
        ),
      );
      const names = registeredNames();
      expect(specs.length).toBeGreaterThan(0);
      expect(specs.filter((spec) => !allowed.has(spec))).toEqual([]);
      expect(specs.map(specName).filter((name) => !names.has(name))).toEqual(
        [],
      );
    },
  );
});
