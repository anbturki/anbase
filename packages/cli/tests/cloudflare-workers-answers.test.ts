import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { type Answers, type Ctx, recordModule } from "@anbase/scaffold";
import { defaultAnswers, recordedBeforeFills, withFills } from "../src/answers";
import { withRecordedAnswers } from "../src/commands/add";
import cloudflareWorkersModule from "../src/modules/cloudflare-workers";
import { openNextClientCtx } from "./support/opennext-client";

const WRANGLER = "apps/client/wrangler.jsonc";

// What cloudflare-workers 0.3.0 wrote from OpenNext's template, before any answer existed.
const TODAYS_OUTPUT = `{
	"$schema": "node_modules/wrangler/config-schema.json",
	"main": ".open-next/worker.js",
	"name": "demo-client",
	"compatibility_date": "2026-08-01",
	"compatibility_flags": ["nodejs_compat", "global_fetch_strictly_public"],
	"assets": {
		"directory": ".open-next/assets",
		"binding": "ASSETS"
	},
	"services": [
		{
			// Self-reference service binding, the service name must match the worker name
			// see https://opennext.js.org/cloudflare/caching
			"binding": "WORKER_SELF_REFERENCE",
			"service": "demo-client"
		}
	],
	"images": {
		// Enable image optimization
		// see https://opennext.js.org/cloudflare/howtos/image
		"binding": "IMAGES"
	}
}
`;

// 0.5.0 adds Workers Logs, on by default: without the key a deploy to an
// existing Worker turns them off.
function withObservability(enabled: boolean): string {
  return TODAYS_OUTPUT.replace(
    /\n\}\n$/,
    `,\n\t"observability": {\n\t\t"enabled": ${enabled}\n\t}\n}\n`,
  );
}

const DEFAULT_OUTPUT = withObservability(true);

// Answers recorded before 0.5.0 have no observability, and their deploys
// sent enabled: false; the key now says so.
const UNRECORDED_OUTPUT = withObservability(false);

// The exact text anbase generates for an environment it never listed.
const PROJECT_QA_DEPLOY =
  "opennextjs-cloudflare build --env qa && opennextjs-cloudflare deploy --env qa --experimental-provision=false";

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  ({ dir, ctx } = await openNextClientCtx("anbase-cli-cf-answers-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// Records the answers the way the runner does, so the next apply sees them.
async function render(answers: Answers): Promise<string> {
  await cloudflareWorkersModule.apply(ctx, answers);
  recordModule(
    ctx.manifest,
    cloudflareWorkersModule.id,
    cloudflareWorkersModule.version,
    answers,
  );
  return await ctx.read(WRANGLER);
}

describe("cloudflare-workers Worker answers", () => {
  test("answers without observability render the default, true", async () => {
    expect(await render({})).toBe(DEFAULT_OUTPUT);
  });

  test("the recordedBefore value renders what a project recorded before 0.5.0 deployed", async () => {
    expect(await render({ observability: "false" })).toBe(UNRECORDED_OUTPUT);
  });

  test("an empty observability answer is the default, true", async () => {
    expect(await render({ observability: "" })).toBe(DEFAULT_OUTPUT);
  });

  test("the declared defaults render the same bytes", async () => {
    expect(
      await render({
        environments: "",
        deployScripts: true,
        images: true,
        observability: true,
        observabilitySampling: "",
      }),
    ).toBe(DEFAULT_OUTPUT);
  });

  test("workerName renames the Worker and its self-reference", async () => {
    const config = Bun.JSONC.parse(await render({ workerName: "web-app" })) as {
      name: string;
      services: { binding: string; service: string }[];
    };
    expect(config.name).toBe("web-app");
    expect(config.services).toEqual([
      { binding: "WORKER_SELF_REFERENCE", service: "web-app" },
    ]);
  });

  test("workersDev and previewUrls are written only when answered, keeping the template's comments", async () => {
    const text = await render({
      workersDev: false,
      previewUrls: false,
      observability: "true",
    });
    expect(text).toContain("// Enable image optimization");
    expect(
      text.endsWith(
        '\t},\n\t"workers_dev": false,\n\t"preview_urls": false,\n\t"observability": {\n\t\t"enabled": true\n\t}\n}\n',
      ),
    ).toBe(true);
  });

  test("environments repeat the bindings they do not inherit, pointing at their own Worker", async () => {
    const config = Bun.JSONC.parse(
      await render({ environments: "dev,prd" }),
    ) as {
      env: unknown;
    };
    expect(config.env).toEqual({
      dev: {
        services: [
          { binding: "WORKER_SELF_REFERENCE", service: "demo-client-dev" },
        ],
        images: { binding: "IMAGES" },
      },
      prd: {
        services: [
          { binding: "WORKER_SELF_REFERENCE", service: "demo-client-prd" },
        ],
        images: { binding: "IMAGES" },
      },
    });
  });

  test("observability=false writes enabled: false, which environments inherit", async () => {
    const config = Bun.JSONC.parse(
      await render({ observability: "false", environments: "dev" }),
    ) as { observability: unknown; env: { dev: Record<string, unknown> } };
    expect(config.observability).toEqual({ enabled: false });
    expect(config.env.dev.observability).toBeUndefined();
  });

  test("observabilitySampling sets the Worker's rate, and an environment override repeats enabled", async () => {
    const config = Bun.JSONC.parse(
      await render({
        environments: "dev,prd",
        observability: "true",
        observabilitySampling: "1,prd:0.05",
      }),
    ) as {
      observability: unknown;
      env: Record<string, Record<string, unknown>>;
    };
    expect(config.observability).toEqual({
      enabled: true,
      head_sampling_rate: 1,
    });
    expect(config.env.dev?.observability).toBeUndefined();
    expect(config.env.prd?.observability).toEqual({
      enabled: true,
      head_sampling_rate: 0.05,
    });
  });

  test("observability takes <env>:true|false, writing that environment's block whole", async () => {
    const config = Bun.JSONC.parse(
      await render({
        environments: "dev,prd",
        observability: "true,dev:false",
        observabilitySampling: "0.5",
      }),
    ) as {
      observability: unknown;
      env: Record<string, Record<string, unknown>>;
    };
    expect(config.observability).toEqual({
      enabled: true,
      head_sampling_rate: 0.5,
    });
    expect(config.env.dev?.observability).toEqual({ enabled: false });
    expect(config.env.prd?.observability).toBeUndefined();
  });

  test("images=false leaves the binding out of every environment too", async () => {
    const config = Bun.JSONC.parse(
      await render({ environments: "dev", images: false }),
    ) as { env: { dev: Record<string, unknown> } };
    expect(Object.keys(config.env.dev)).toEqual(["services"]);
  });

  test("compatibilityDate overrides the installed workerd's date", async () => {
    const config = Bun.JSONC.parse(
      await render({ compatibilityDate: "2026-09-10" }),
    ) as {
      compatibility_date: string;
    };
    expect(config.compatibility_date).toBe("2026-09-10");
  });

  const invalid: [Answers, string][] = [
    [{ workerName: "Web" }, "workerName must be lowercase letters"],
    [
      { environments: "dev,,prd" },
      "environments must be a comma-separated list",
    ],
    [{ previewUrls: "no" }, "previewUrls must be true or false"],
    [{ observability: "on" }, 'or empty for the default (true), not "on"'],
    [{ observability: "TRUE" }, 'not "TRUE"'],
    [{ observability: " true" }, 'not " true"'],
    [
      { observability: "true,dev:false,dev:true", environments: "dev" },
      "observability lists dev twice",
    ],
    [
      {
        environments: "dev",
        observability: "true,dev:false",
        observabilitySampling: "dev:0.5",
      },
      "observabilitySampling sets a rate for dev, where observability is false",
    ],
    [
      { observabilitySampling: "1.5" },
      "observabilitySampling must be a comma-separated list",
    ],
    [
      { observabilitySampling: "1,1" },
      "observabilitySampling lists the top-level Worker twice",
    ],
    [
      { environments: "dev", observabilitySampling: "stg:0.5" },
      "observabilitySampling names stg, which is not one of cloudflare-workers.environments (dev)",
    ],
    [
      { observability: "false", observabilitySampling: "0.5" },
      "observabilitySampling sets a rate for the top-level Worker, where observability is false",
    ],
  ];
  test.each(invalid)(
    "rejects %p before installing anything",
    async (answers, message) => {
      await expect(cloudflareWorkersModule.apply(ctx, answers)).rejects.toThrow(
        message,
      );
      expect(ctx.recorded).toEqual([]);
      expect(await ctx.exists(WRANGLER)).toBe(false);
    },
  );
});

describe("cloudflare-workers release scripts", () => {
  async function scripts(): Promise<Record<string, string>> {
    const pkg = JSON.parse(await ctx.read("apps/client/package.json")) as {
      scripts: Record<string, string>;
    };
    return pkg.scripts;
  }

  const DEPLOY =
    "opennextjs-cloudflare build && opennextjs-cloudflare deploy --experimental-provision=false";

  test("without environments, deploy and upload target the top-level Worker as before", async () => {
    await render({});
    const generated = await scripts();
    expect(generated.deploy).toBe(DEPLOY);
    expect(generated.upload).toBe(
      "opennextjs-cloudflare build && opennextjs-cloudflare upload --experimental-provision=false",
    );
    expect(Object.keys(generated).sort()).toEqual([
      "cf-typegen",
      "deploy",
      "preview",
      "upload",
    ]);
  });

  test("topLevelRelease keeps the bare deploy releasing the top-level Worker next to deploy:<env>", async () => {
    await render({ environments: "stg", topLevelRelease: true });
    const generated = await scripts();
    expect(generated.deploy).toBe(DEPLOY);
    expect(generated["deploy:stg"]).toBe(
      "opennextjs-cloudflare build --env stg && opennextjs-cloudflare deploy --env stg --experimental-provision=false",
    );
    await render({ environments: "stg" });
    expect((await scripts()).deploy).toBe(
      'echo "deploy targets one wrangler environment, run deploy:stg" 1>&2 && exit 1',
    );
  });

  test("environments get <script>:<env>, and the bare script fails naming them", async () => {
    await render({ environments: "dev,prd" });
    const generated = await scripts();
    expect(generated["deploy:dev"]).toBe(
      "opennextjs-cloudflare build --env dev && opennextjs-cloudflare deploy --env dev --experimental-provision=false",
    );
    expect(generated["upload:prd"]).toBe(
      "opennextjs-cloudflare build --env prd && opennextjs-cloudflare upload --env prd --experimental-provision=false",
    );
    expect(generated.deploy).toBe(
      'echo "deploy targets one wrangler environment, run deploy:dev or deploy:prd" 1>&2 && exit 1',
    );
    expect(generated.upload).toBe(
      'echo "upload targets one wrangler environment, run upload:dev or upload:prd" 1>&2 && exit 1',
    );
  });

  test.each([["system"], ["bun"]])(
    "the bare script really fails, with the message on stderr (--shell=%s)",
    async (shell) => {
      await render({ environments: "dev" });
      const run = Bun.spawnSync(["bun", "run", `--shell=${shell}`, "deploy"], {
        cwd: join(dir, "apps/client"),
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(run.exitCode).toBe(1);
      expect(run.stderr.toString()).toContain(
        "deploy targets one wrangler environment, run deploy:dev",
      );
    },
  );

  test("deployScripts=false splits build:worker the same way", async () => {
    await render({ environments: "dev", deployScripts: false });
    const generated = await scripts();
    expect(generated["build:worker:dev"]).toBe(
      "opennextjs-cloudflare build --env dev",
    );
    expect(generated["build:worker"]).toBe(
      'echo "build:worker targets one wrangler environment, run build:worker:dev" 1>&2 && exit 1',
    );
    expect(generated.deploy).toBeUndefined();
  });

  test("re-applying with environments replaces a generated deploy, and leaves a customised one", async () => {
    await render({});
    await ctx.patchPkg("apps/client", (pkg) => {
      pkg.scripts ??= {};
      pkg.scripts.upload = "bun run build:ci && opennextjs-cloudflare upload";
    });
    await cloudflareWorkersModule.apply(ctx, { environments: "dev" });
    const generated = await scripts();
    expect(generated.deploy).toBe(
      'echo "deploy targets one wrangler environment, run deploy:dev" 1>&2 && exit 1',
    );
    expect(generated.upload).toBe(
      "bun run build:ci && opennextjs-cloudflare upload",
    );
    expect(generated["upload:dev"]).toContain("upload --env dev");
  });

  test.each([
    ["dev,prd", "", ["deploy", "upload"]],
    ["dev", "stg", ["deploy", "deploy:stg", "upload", "upload:stg"]],
  ])(
    "going from environments %p to %p prunes the scripts it no longer generates",
    async (from, to, expected) => {
      await render({ environments: from });
      await ctx.patchPkg("apps/client", (pkg) => {
        pkg.scripts ??= {};
        pkg.scripts["deploy:qa"] = PROJECT_QA_DEPLOY;
      });
      await cloudflareWorkersModule.apply(ctx, { environments: to });
      const names = Object.keys(await scripts()).filter((name) =>
        /^(deploy|upload|build:worker)/.test(name),
      );
      expect(names.sort()).toEqual([...expected, "deploy:qa"].sort());
    },
  );

  test("switching deployScripts off with environments drops the deploy scripts", async () => {
    await render({ environments: "dev" });
    await cloudflareWorkersModule.apply(ctx, {
      environments: "dev",
      deployScripts: false,
    });
    const names = Object.keys(await scripts()).filter((name) =>
      /^(deploy|upload|build:worker)/.test(name),
    );
    expect(names.sort()).toEqual(["build:worker", "build:worker:dev"]);
  });

  test("revert removes the recorded environments' scripts and keeps a project environment's, even in generated form", async () => {
    await render({ environments: "dev,prd" });
    await ctx.patchPkg("apps/client", (pkg) => {
      pkg.scripts ??= {};
      pkg.scripts["deploy:qa"] = PROJECT_QA_DEPLOY;
    });
    await cloudflareWorkersModule.revert?.(ctx, { environments: "dev,prd" });
    expect(await scripts()).toEqual({
      "deploy:qa": PROJECT_QA_DEPLOY,
    });
  });
});

describe("cloudflare-workers recorded before 0.5.0: observability's recordedBefore", () => {
  const MODULES = [cloudflareWorkersModule];

  function project(answers: Answers | undefined, version = "0.4.0") {
    recordModule(ctx.manifest, cloudflareWorkersModule.id, version, answers);
    return ctx.manifest;
  }

  test("with no observability answer, the upgrade fills false, what its deploys sent", async () => {
    const answers = { environments: "dev" };
    const fills = recordedBeforeFills(MODULES, project(answers));
    expect(fills).toEqual([
      {
        moduleId: "cloudflare-workers",
        key: "observability",
        value: "false",
        since: "0.5.0",
      },
    ]);
    const filled = withFills({}, fills)["cloudflare-workers"];
    expect(filled).toEqual({ observability: "false" });
    expect(
      Bun.JSONC.parse(await render({ ...answers, ...filled })),
    ).toMatchObject({ observability: { enabled: false } });
  });

  test("a manifest too old to record answers gets the fill too", () => {
    expect(recordedBeforeFills(MODULES, project(undefined))).toHaveLength(1);
  });

  test("a manifest recorded at 0.5.0 gets no fill", () => {
    expect(recordedBeforeFills(MODULES, project({}, "0.5.0"))).toEqual([]);
  });

  test("an answer recorded, or passed to the upgrade, wins over the fill", () => {
    const recorded = project({ observability: "true" });
    expect(recordedBeforeFills(MODULES, recorded)).toEqual([]);
    const passed = { "cloudflare-workers": { observability: "true" } };
    expect(recordedBeforeFills(MODULES, project({}), passed)).toEqual([]);
  });

  test("a forced re-apply of a 0.4.0 project fills false, even without --answer", () => {
    project({ environments: "dev" });
    expect(withRecordedAnswers(MODULES, ctx.manifest, {})).toEqual({
      "cloudflare-workers": { environments: "dev", observability: "false" },
    });
  });

  test("a forced re-apply with a partial --answer keeps the recorded observability", async () => {
    const recorded = { ...defaultAnswers(cloudflareWorkersModule) };
    recordModule(ctx.manifest, cloudflareWorkersModule.id, "0.5.0", recorded);
    const answers = withRecordedAnswers(MODULES, ctx.manifest, {
      "cloudflare-workers": { images: false },
    })["cloudflare-workers"];
    expect(answers).toEqual({ ...recorded, images: false });
    expect(Bun.JSONC.parse(await render(answers ?? {}))).toMatchObject({
      observability: { enabled: true },
    });
  });
});
