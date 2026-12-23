import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Answers, type Ctx, recordModule } from "@anbase/scaffold";
import cloudflareWorkersModule from "../src/modules/cloudflare-workers";
import { openNextClientCtx } from "./support/opennext-client";

const WRANGLER = "apps/client/wrangler.jsonc";
const API_FETCH = "apps/client/src/lib/api-fetch.ts";

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  ({ dir, ctx } = await openNextClientCtx("anbase-cli-cf-services-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function apply(answers: Answers): Promise<void> {
  await cloudflareWorkersModule.apply(ctx, answers);
  recordModule(
    ctx.manifest,
    cloudflareWorkersModule.id,
    cloudflareWorkersModule.version,
    answers,
  );
}

async function config(): Promise<unknown> {
  return Bun.JSONC.parse(await ctx.read(WRANGLER));
}

const SELF = { binding: "WORKER_SELF_REFERENCE", service: "demo-client" };

describe("cloudflare-workers services", () => {
  test("services follow the self-reference, and the template's comment stays", async () => {
    await apply({ services: "API=demo-backend,AUTH=demo-auth#Auth" });
    const text = await ctx.read(WRANGLER);
    expect(text).toContain(
      '\t\t\t"service": "demo-client"\n\t\t},\n\t\t{\n\t\t\t"binding": "API",\n\t\t\t"service": "demo-backend"\n\t\t},',
    );
    expect(text).toContain("// Self-reference service binding");
    expect(await config()).toMatchObject({
      services: [
        SELF,
        { binding: "API", service: "demo-backend" },
        { binding: "AUTH", service: "demo-auth", entrypoint: "Auth" },
      ],
    });
  });

  test("each environment binds <worker>-<env>, unless an override names its own", async () => {
    await apply({
      environments: "dev,prd",
      services: "API=demo-backend,prd:API=api-live#Public",
    });
    expect(await config()).toMatchObject({
      env: {
        dev: {
          services: [
            { binding: "WORKER_SELF_REFERENCE", service: "demo-client-dev" },
            { binding: "API", service: "demo-backend-dev" },
          ],
        },
        prd: {
          services: [
            { binding: "WORKER_SELF_REFERENCE", service: "demo-client-prd" },
            { binding: "API", service: "api-live", entrypoint: "Public" },
          ],
        },
      },
    });
  });

  test("a binding OpenNext reads itself is refused before anything is written", async () => {
    await expect(apply({ services: "ASSETS=demo-backend" })).rejects.toThrow(
      "cloudflare-workers: services binds ASSETS, which @opennextjs/cloudflare uses itself",
    );
    expect(await ctx.exists(WRANGLER)).toBe(false);
  });

  test("a string var OpenNext reads is refused as a binding name too", async () => {
    await expect(
      apply({ services: "CF_WORKER_NAME=demo-backend" }),
    ).rejects.toThrow(
      "services binds CF_WORKER_NAME, which @opennextjs/cloudflare uses itself",
    );
  });

  test("a re-apply over an existing wrangler.jsonc without the API binding warns how to write it", async () => {
    const warnings: string[] = [];
    ctx.log.warn = (message: string) => {
      warnings.push(message);
    };
    await apply({});
    expect(warnings).toEqual([]);

    await apply({ services: "API=demo-backend", apiBinding: "API" });

    expect(warnings.join("\n")).toContain(
      "apps/client/wrangler.jsonc was left as it is and has no API service binding, which apps/client/src/lib/api-fetch.ts uses; run anbase upgrade cloudflare-workers --apply to write it.",
    );
  });

  test("a first apply that writes the binding does not warn", async () => {
    const warnings: string[] = [];
    ctx.log.warn = (message: string) => {
      warnings.push(message);
    };
    await apply({ services: "API=demo-backend", apiBinding: "API" });
    await apply({ services: "API=demo-backend", apiBinding: "API" });
    expect(warnings).toEqual([]);
  });

  test("without apiBinding no helper is written", async () => {
    await apply({ services: "API=demo-backend" });
    expect(await ctx.exists(API_FETCH)).toBe(false);
  });

  test("apiBinding writes apiFetch over that binding and installs @anbase/reverse-proxy", async () => {
    await apply({ services: "API=demo-backend", apiBinding: "API" });
    const source = await ctx.read(API_FETCH);
    expect(source).toContain('const API_BINDING = "API";');
    expect(source).toContain(
      'const withDefaults: RequestInit = { redirect: "manual", ...init };',
    );
    expect(source).toContain(
      'if (process.env.NODE_ENV === "development") return fetch(input, withDefaults);',
    );
    const args = ctx.recorded.flatMap((command) => command.args);
    expect(args.some((arg) => arg.startsWith("@anbase/reverse-proxy@"))).toBe(
      true,
    );
  });

  test("apiBinding must be one of the services' bindings", async () => {
    await expect(
      apply({ services: "API=demo-backend", apiBinding: "BACKEND" }),
    ).rejects.toThrow(
      "cloudflare-workers: apiBinding must be one of services' bindings (API), not BACKEND",
    );
    expect(await ctx.exists(API_FETCH)).toBe(false);
  });

  test("a re-apply moves an unedited helper to the new binding, and leaves an edited one", async () => {
    await apply({
      services: "API=demo-backend,CORE=demo-core",
      apiBinding: "API",
    });
    await apply({
      services: "API=demo-backend,CORE=demo-core",
      apiBinding: "CORE",
    });
    expect(await ctx.read(API_FETCH)).toContain('const API_BINDING = "CORE";');

    writeFileSync(join(dir, API_FETCH), "export const mine = true;\n");
    await apply({
      services: "API=demo-backend,CORE=demo-core",
      apiBinding: "API",
    });
    expect(await ctx.read(API_FETCH)).toBe("export const mine = true;\n");
  });

  test("revert deletes an unedited helper", async () => {
    const answers = { services: "API=demo-backend", apiBinding: "API" };
    await apply(answers);
    await cloudflareWorkersModule.revert?.(ctx, answers);
    expect(await ctx.exists(API_FETCH)).toBe(false);
  });
});
