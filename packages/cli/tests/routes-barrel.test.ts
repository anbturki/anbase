import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CHAIN_EDIT_REFUSAL, createCtx, createLogger } from "@anbase/scaffold";
import { BACKEND_ROUTES_BARREL } from "../src/modules/paths";
import {
  mountOnRoutesBarrel,
  unmountFromRoutesBarrel,
} from "../src/modules/routes-barrel";

const NOTES = { file: "notes", exported: "noteRoutes" };

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-routes-barrel-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function ctxWithBarrel(barrel: string) {
  const path = join(dir, BACKEND_ROUTES_BARREL);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, barrel);
  return createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
}

describe("routes barrel warnings", () => {
  test.each([
    ["export const routes = buildRoutes();\n", CHAIN_EDIT_REFUSAL.notAChain],
    ['import { Elysia } from "elysia";\n', CHAIN_EDIT_REFUSAL.exportMissing],
    ["export const routes = (", CHAIN_EDIT_REFUSAL.unparseable],
  ])("a refused mount names why: %j", async (barrel, reason) => {
    const ctx = await ctxWithBarrel(barrel);

    await mountOnRoutesBarrel(ctx, NOTES);

    expect(ctx.warnings.map((warning) => warning.message)).toEqual([
      `${BACKEND_ROUTES_BARREL} no longer matches the generated shape (${reason}); mount noteRoutes by hand.`,
    ]);
  });

  test("a refused unmount names why", async () => {
    const aliased = `import { Elysia } from "elysia";
import { noteRoutes as notes } from "./notes";

export const routes = new Elysia().use(notes);
`;
    const ctx = await ctxWithBarrel(aliased);

    await unmountFromRoutesBarrel(ctx, NOTES);

    expect(ctx.warnings.map((warning) => warning.message)).toEqual([
      `${BACKEND_ROUTES_BARREL} no longer matches the generated shape (${CHAIN_EDIT_REFUSAL.identifierTaken}); remove noteRoutes by hand.`,
    ]);
  });
});
