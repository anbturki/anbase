import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, createCtx } from "@anbase/scaffold";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import { BUN_VERSION } from "../src/modules/toolchain";

// create-next-app 16.3.6 run with the client module's flags through
// `bunx --bun` on a Bun 1.4.2 host: it declares the Bun bunx reports.
const GENERATED_PKG = {
  name: "client",
  version: "0.1.0",
  private: true,
  scripts: { dev: "next dev", build: "next build", start: "next start" },
  dependencies: { next: "16.3.6", react: "19.2.8", "react-dom": "19.2.8" },
  devDependencies: {
    "@tailwindcss/postcss": "^4",
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "babel-plugin-react-compiler": "1.0.0",
    tailwindcss: "^4",
    typescript: "^5",
  },
  packageManager: "bun@1.3.5",
  ignoreScripts: ["sharp", "unrs-resolver"],
  trustedDependencies: ["sharp", "unrs-resolver"],
};

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-client-pm-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "web",
    target: "render",
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await ctx.read(path)) as Record<string, unknown>;
}

async function applyOver(generated: Record<string, unknown>): Promise<void> {
  await baseModule.apply(ctx, {});
  await ctx.write(
    "apps/client/package.json",
    `${JSON.stringify(generated, null, 2)}\n`,
  );
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await clientModule.apply(ctx, {});
}

test("drops create-next-app's packageManager, leaving the root's as the only one", async () => {
  await applyOver(GENERATED_PKG);

  const member = await readJson("apps/client/package.json");
  expect(Object.hasOwn(member, "packageManager")).toBe(false);
  const root = await readJson("package.json");
  expect(root.packageManager).toBe(`bun@${BUN_VERSION}`);
});

test("leaves every other generated field as before", async () => {
  await applyOver(GENERATED_PKG);

  const { packageManager: _dropped, ...expectedRest } = GENERATED_PKG;
  const { typescript: _pin, ...expectedDevDeps } =
    GENERATED_PKG.devDependencies;
  const member = await readJson("apps/client/package.json");
  expect(member).toEqual({
    ...expectedRest,
    name: "@demo/client",
    scripts: {
      dev: "bun --env-file=../../.env next dev -p 3000",
      build: "bun --env-file=../../.env next build",
      start: "bun --env-file=../../.env next start -p 3000",
      typecheck: "next typegen && tsc --noEmit",
    },
    devDependencies: expectedDevDeps,
  });
});

test("a generated package.json without packageManager applies unchanged", async () => {
  const { packageManager: _absent, ...withoutField } = GENERATED_PKG;
  await applyOver(withoutField);

  const member = await readJson("apps/client/package.json");
  expect(Object.hasOwn(member, "packageManager")).toBe(false);
  expect(member.name).toBe("@demo/client");
});
