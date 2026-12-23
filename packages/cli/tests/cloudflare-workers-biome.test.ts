import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import type { Ctx } from "@anbase/scaffold";
import biomeModule from "../src/modules/biome";
import cloudflareWorkersModule from "../src/modules/cloudflare-workers";
import { openNextClientCtx } from "./support/opennext-client";

const BIOME_JSON = "biome.json";
const IGNORE = "!apps/client/cloudflare-env.d.ts";

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  ({ dir, ctx } = await openNextClientCtx("anbase-cli-cf-biome-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function biomeIncludes(): Promise<unknown> {
  const config: { files?: { includes?: unknown } } = JSON.parse(
    await ctx.read(BIOME_JSON),
  );
  return config.files?.includes;
}

const BIOME_EVENT = {
  id: biomeModule.id,
  version: biomeModule.version,
  answers: {},
};

describe("cloudflare-workers keeps wrangler's generated types out of biome", () => {
  test("biome applied first: the apply adds the ignore", async () => {
    await biomeModule.apply(ctx, {});
    await cloudflareWorkersModule.apply(ctx, {});

    expect(await biomeIncludes()).toContain(IGNORE);
  });

  test("biome applied later: the sibling hook adds it", async () => {
    await cloudflareWorkersModule.apply(ctx, {});
    expect(await ctx.exists(BIOME_JSON)).toBe(false);

    await biomeModule.apply(ctx, {});
    await cloudflareWorkersModule.onSiblingApplied?.(ctx, BIOME_EVENT);

    expect(await biomeIncludes()).toContain(IGNORE);
  });

  test("workerTypesPath moves cf-typegen's output and the ignore, and a re-apply follows it", async () => {
    await biomeModule.apply(ctx, {});
    await cloudflareWorkersModule.apply(ctx, {});
    ctx.manifest.modules[cloudflareWorkersModule.id] = {
      version: cloudflareWorkersModule.version,
      appliedAt: "2026-10-05T00:00:00.000Z",
      answers: {},
    };

    await cloudflareWorkersModule.apply(ctx, {
      workerTypesPath: "types/cloudflare-env.d.ts",
    });

    const pkg = JSON.parse(await ctx.read("apps/client/package.json"));
    expect(pkg.scripts["cf-typegen"]).toBe(
      "mkdir -p types && wrangler types --env-interface CloudflareEnv types/cloudflare-env.d.ts",
    );
    const includes = await biomeIncludes();
    expect(includes).toContain("!apps/client/types/cloudflare-env.d.ts");
    expect(includes).not.toContain(IGNORE);
  });

  test("a project created before the ignore is told to add it by hand", () => {
    expect(cloudflareWorkersModule.changes).toContainEqual({
      kind: "note",
      version: "0.7.1",
      summary:
        "biome skips apps/client/cloudflare-env.d.ts, the types cf-typegen writes",
      steps: [`With biome, add "${IGNORE}" to files.includes in biome.json`],
    });
  });

  test("the ignore names the file cf-typegen writes, and revert takes it out", async () => {
    await biomeModule.apply(ctx, {});
    await cloudflareWorkersModule.apply(ctx, {});
    const pkg = JSON.parse(await ctx.read("apps/client/package.json"));
    expect(pkg.scripts["cf-typegen"]).toEndWith(" cloudflare-env.d.ts");

    await cloudflareWorkersModule.revert?.(ctx, {});

    expect(await biomeIncludes()).not.toContain(IGNORE);
  });
});
