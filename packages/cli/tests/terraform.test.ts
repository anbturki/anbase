import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  type Answers,
  CTX_TARGET,
  type Ctx,
  type CtxTarget,
  createCtx,
  createLogger,
  newManifest,
  recordModule,
  revert,
  run,
} from "@anbase/scaffold";
import { AnswerError } from "../src/answers";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { TERRAFORM_DEFAULTS } from "../src/modules/terraform/answers";
import { checkUnique } from "../src/modules/terraform/catalog";
import {
  ACCOUNT_ID_KEY,
  checkTerraformAnswers,
  parsePostgresVersionAnswer,
  parseProviderSourcesAnswer,
  parseRegionAnswer,
  parseTokensAnswer,
  resolveTerraformContract,
  STATE_REGION_TARGET,
  TERRAFORM_KEYS,
  TERRAFORM_OUTPUTS,
  TOKEN_JOBS,
  tokenKey,
  tokenKeyName,
} from "../src/modules/terraform/contract";
import { attr, block, hclFile } from "../src/modules/terraform/hcl";
import { droppedParts } from "../src/modules/terraform/kept";
import { resolveTerraformSettings } from "../src/modules/terraform/settings";
import { siblingAnswers } from "../src/modules/terraform/siblings";
import { renderTree } from "../src/modules/terraform/tree";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];

const TF = "infra/terraform";

let dir = "";
let ctx: Ctx;
let warnings: string[];

const OK = { stdout: "", stderr: "", exitCode: 0 };

/** A render ctx by default; `disk` runs on the project, where the plan's warnings are reported. */
async function freshProject(
  target: CtxTarget = CTX_TARGET.render,
): Promise<void> {
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-terraform-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target,
    log: createLogger({ quiet: true }),
    exec: async () => OK,
  });
  warnings = [];
  ctx.log.warn = (message: string) => {
    warnings.push(message);
  };
}

beforeEach(() => freshProject());

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

function walk(path: string): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const full = join(path, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** Every file under the Terraform directory, by path from the project root. */
async function tree(root = TF): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  let files: string[] = [];
  try {
    files = walk(join(dir, root));
  } catch {
    return out;
  }
  for (const file of files.sort()) {
    out[relative(dir, file)] = await Bun.file(file).text();
  }
  return out;
}

async function read(path: string): Promise<string> {
  return ctx.read(`${TF}/${path}`);
}

async function exists(path: string): Promise<boolean> {
  return ctx.exists(`${TF}/${path}`);
}

function withTerraform(
  extra: readonly BuiltInModuleId[] = [],
): ReturnType<typeof modulesByIds> {
  return modulesByIds([...API, ...extra, "terraform"]);
}

const WORKERS: Answers = { environments: "dev,prd" };

describe("terraform with no answers", () => {
  test("renders a tree for the api preset: state bucket, state tokens and a Neon project per environment", async () => {
    await run(ctx, withTerraform(), {});
    expect(Object.keys(await tree())).toEqual(
      [
        ".gitignore",
        "bin/ci-keys",
        "bin/tf",
        "bin/write-token-keys",
        "bootstrap/main.tf",
        "bootstrap/outputs.tf",
        "bootstrap/providers.tf",
        "bootstrap/state-tokens.tf",
        "bootstrap/variables.tf",
        "bootstrap/versions.tf",
        "envs/dev/main.tf",
        "envs/dev/outputs.tf",
        "envs/dev/providers.tf",
        "envs/dev/versions.tf",
        "envs/prd/main.tf",
        "envs/prd/outputs.tf",
        "envs/prd/providers.tf",
        "envs/prd/versions.tf",
        "modules/neon/main.tf",
        "modules/neon/outputs.tf",
        "modules/neon/variables.tf",
        "modules/neon/versions.tf",
      ].map((path) => `${TF}/${path}`),
    );
    const versions = await read("envs/dev/versions.tf");
    expect(versions).toContain('required_version = ">= 1.11"');
    expect(versions).toContain('bucket                      = "demo-tfstate"');
    expect(versions).toContain(
      'key                         = "dev/terraform.tfstate"',
    );
    expect(versions).toContain('source  = "kislerdm/neon"');
    expect(versions).toContain('version = "= 0.18.0"');
    expect(versions).not.toContain("cloudflare");
    const main = await read("envs/prd/main.tf");
    expect(main).toContain('source = "../../modules/neon"');
    expect(main).toContain('name          = "demo-prd"');
    expect(main).toContain('owner_role    = "app_owner"');
    expect(main).toContain("pg_version    = 17");
    expect(main).not.toContain('module "postgres"');
    const tokens = await read("bootstrap/state-tokens.tf");
    expect(tokens).toContain('name = "demo-tfstate-ro"');
    expect(await read("modules/neon/main.tf")).toContain(
      "prevent_destroy = true",
    );
    expect(await read("bootstrap/main.tf")).toContain("prevent_destroy = true");
    const tf = await read("bin/tf");
    expect(tf).toContain(`keys_dir="\${DEMO_KEYS_DIR:-$HOME/.keys}"`);
    expect(tf).toContain("printf '%s' \"$HOME/.CLOUDFLARE_ROOT_API_TOKEN\"");
    expect(tf).toContain('exec "terraform" "$@"');
    expect(tf.match(/^token_file\(\)/gm)).toHaveLength(1);
  });

  test("resolves every default from the one defaults table", () => {
    const settings = resolveTerraformSettings("demo", {});
    expect(settings).toMatchObject({
      dir: TERRAFORM_DEFAULTS.dir,
      envsDir: TERRAFORM_DEFAULTS.envsDir,
      environments: ["dev", "prd"],
      topLevelEnvironment: undefined,
      stateBackend: "r2",
      stateBucket: "demo-tfstate",
      edge: "cloudflare",
      database: "neon",
      namePrefix: "demo",
      tokens: undefined,
      keysPrefix: "DEMO_",
      terraformBinary: "terraform",
      appRole: undefined,
      neonOwnerRole: undefined,
    });
    for (const names of [
      settings.neonProjectName,
      settings.neonDatabaseName,
      settings.neonBranchName,
    ]) {
      expect(names.fallback).toBeUndefined();
      expect(names.overrides.size).toBe(0);
    }
    expect(settings.r2.buckets).toEqual([]);
    expect(settings.postgresVersion.fallback).toBe(17);
    expect(settings.preventDestroy.fallback).toBe(true);
    expect(settings.hyperdriveCaching.fallback).toBe(false);
    expect(settings.providers.neon).toEqual({
      source: "kislerdm/neon",
      version: "= 0.18.0",
    });
  });

  test("an app name with other characters derives a valid prefix and keys prefix", () => {
    const settings = resolveTerraformSettings("My_App.2", {});
    expect(settings.namePrefix).toBe("my-app-2");
    expect(settings.keysPrefix).toBe("MY_APP_2_");
  });
});

describe("with the Workers modules", () => {
  test("adds a Worker shell, Hyperdrive and an R2 bucket per environment, with a token per job", async () => {
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: { "backend-workers": WORKERS, db: { appRole: "app_user" } },
    });
    const main = await read("envs/dev/main.tf");
    expect(main).toContain('"demo-backend-dev" = {');
    expect(main).toContain(
      'tags = ["cf:service=demo-backend", "cf:environment=dev"]',
    );
    expect(main).toContain("cloudflare = cloudflare.hyperdrive");
    expect(main).toContain('name       = "demo-dev-files"');
    expect(main).toContain("user     = module.postgres.role_name");
    expect(main).toContain('role_name = "app_user"');
    const tokens = await read("bootstrap/tokens.tf");
    for (const job of ["workers", "hyperdrive", "r2", "plan", "deploy"]) {
      expect(tokens).toContain(`name = "demo-${job}"`);
    }
    expect(tokens).toContain(
      'account = ["Workers Scripts Read", "Hyperdrive Read", "Workers R2 Storage Read"]',
    );
    const sync = await read("bin/sync-answers");
    expect(sync).toContain(
      'hyperdrive_id_values+=("dev:$(output dev hyperdrive_id)")',
    );
    expect(sync).toContain('r2_bucket_values+=("prd:$(output prd r2_bucket)")');
    expect(sync).toContain('--answer "db.hyperdriveIds=');
    expect(sync).toContain('--answer "storage.r2Buckets=');
    expect(await exists("modules/workers/main.tf")).toBe(true);
    expect(await exists("modules/postgres/main.tf")).toBe(true);
  });

  test("a bucket storage names keeps that name, and the rest are derived", async () => {
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {
        "backend-workers": WORKERS,
        storage: { r2Buckets: "dev:legacy-uploads,prd:demo-prd-files" },
      },
    });
    expect(await read("envs/dev/main.tf")).toContain(
      'name       = "legacy-uploads"',
    );
    expect(await read("envs/prd/main.tf")).toContain(
      'name       = "demo-prd-files"',
    );
  });

  test("a Worker environment without a root, and a Worker without environments, are reported", async () => {
    await freshProject(CTX_TARGET.disk);
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": { environments: "dev,stg" } },
    });
    expect(warnings).toContain(
      "terraform: the backend Worker's stg environment has no Terraform root, so nothing creates demo-backend-stg; add stg to terraform.environments.",
    );
    expect(warnings).toContain(
      "terraform: Hyperdrive connects as the database owner, which can change the schema; give the runtime its own role with --answer db.appRole=<role> (or terraform.appRole).",
    );

    await freshProject(CTX_TARGET.disk);
    await run(ctx, withTerraform(["backend-workers"]), {});
    expect(warnings).toContain(
      "terraform: the backend Worker has no environments and terraform.topLevelEnvironment is not set, so no Terraform root owns demo-backend; set it with --answer terraform.topLevelEnvironment=<env>.",
    );
    expect(await exists("modules/workers/main.tf")).toBe(false);
  });

  test("an upgrade's render reports none of them, since it renders partial and recorded states", async () => {
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": { environments: "dev,stg" } },
    });
    expect(
      warnings.filter((warning) => warning.startsWith("terraform:")),
    ).toEqual([]);
  });

  test("topLevelEnvironment gives that root the top-level Worker and feeds the bare answers", async () => {
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {
        "backend-workers": { environments: "stg" },
        terraform: { environments: "stg,prd", topLevelEnvironment: "prd" },
      },
    });
    const prd = await read("envs/prd/main.tf");
    expect(prd).toContain('"demo-backend" = {');
    expect(prd).toContain('tags = ["cf:service=demo-backend"]');
    const sync = await read("bin/sync-answers");
    expect(sync).toContain(
      'hyperdrive_id_values+=("stg:$(output stg hyperdrive_id)")',
    );
    expect(sync).toContain(
      'hyperdrive_id_values+=("$(output prd hyperdrive_id)")',
    );
  });

  test("shells follow the Workers' observability answers", async () => {
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: {
        "backend-workers": {
          environments: "dev,prd",
          observability: "true,dev:false",
          observabilitySampling: "prd:0.25",
        },
      },
    });
    expect(await read("envs/dev/main.tf")).toContain("enabled = false");
    const prd = await read("envs/prd/main.tf");
    expect(prd).toContain("enabled            = true");
    expect(prd).toContain("head_sampling_rate = 0.25");
  });

  test("a storage jurisdiction puts the bucket there", async () => {
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {
        "backend-workers": WORKERS,
        storage: { r2Jurisdiction: "eu,prd:fedramp" },
      },
    });
    expect(await read("envs/dev/main.tf")).toContain('jurisdiction = "eu"');
    expect(await read("envs/prd/main.tf")).toContain(
      'jurisdiction = "fedramp"',
    );
  });

  test("the client Worker gets a shell named as cloudflare-workers deploys it", () => {
    const files = renderTree(
      "demo",
      {},
      {
        "cloudflare-workers": {
          environments: "dev,prd",
          observability: "false",
        },
      },
    ).files;
    const main = files.get(`${TF}/envs/dev/main.tf`) ?? "";
    expect(main).toContain('"demo-client-dev" = {');
    expect(main).toContain("enabled = false");
  });

  test("a client recorded before cloudflare-workers 0.5.0 keeps its shell's logs off", () => {
    const manifest = newManifest({
      scope: "@demo",
      appName: "demo",
      preset: "web",
    });
    recordModule(manifest, "cloudflare-workers", "0.4.0", {
      environments: "dev",
    });
    const main =
      renderTree("demo", {}, siblingAnswers(manifest)).files.get(
        `${TF}/envs/dev/main.tf`,
      ) ?? "";
    expect(main).toContain("enabled = false");
  });
});

describe("closed-set answers", () => {
  test("stateBackend=s3 uses an existing bucket, so bootstrap only exists for the tokens", async () => {
    await run(ctx, withTerraform(), {
      answers: {
        terraform: {
          stateBackend: "s3",
          region: "state:eu-west-1",
          stateBucket: "acme-state",
        },
      },
    });
    const versions = await read("envs/dev/versions.tf");
    expect(versions).toContain('bucket       = "acme-state"');
    expect(versions).toContain('region       = "eu-west-1"');
    expect(versions).not.toContain("skip_s3_checksum");
    expect(await exists("bootstrap/versions.tf")).toBe(false);
    expect(await read("bin/tf")).toContain(
      "# The S3 state is reached with the AWS credentials already in the environment.",
    );
  });

  test("stateBackend=local writes no backend block", async () => {
    await run(ctx, withTerraform(), {
      answers: { terraform: { stateBackend: "local" } },
    });
    expect(await read("envs/dev/versions.tf")).not.toContain("backend");
    expect(await exists("bootstrap/versions.tf")).toBe(false);
    expect(await exists("bin/write-token-keys")).toBe(false);
  });

  test("edge=none with local state writes no Cloudflare code anywhere", async () => {
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {
        "backend-workers": WORKERS,
        terraform: { edge: "none", stateBackend: "local" },
      },
    });
    for (const [path, content] of Object.entries(await tree())) {
      expect({ path, cloudflare: /cloudflare/i.test(content) }).toEqual({
        path,
        cloudflare: false,
      });
    }
    expect(await exists("bin/sync-answers")).toBe(false);
  });

  test("database=none creates no Neon project, and so no Hyperdrive", async () => {
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": WORKERS, terraform: { database: "none" } },
    });
    const main = await read("envs/dev/main.tf");
    expect(main).not.toContain("neon");
    expect(main).not.toContain("hyperdrive");
    expect(main).toContain('"demo-backend-dev" = {');
    expect(await read("bin/tf")).not.toContain("NEON_API_KEY");
  });
});

describe("each answer changes what it names", () => {
  const cases: readonly (readonly [Answers, string, string])[] = [
    [{ dir: "ops/tf" }, "ops/tf/envs/dev/versions.tf", "dev/terraform.tfstate"],
    [
      { envsDir: "environments/cloud" },
      `${TF}/environments/cloud/dev/main.tf`,
      'source = "../../../modules/neon"',
    ],
    [{ environments: "qa" }, `${TF}/envs/qa/main.tf`, '"demo-qa"'],
    [
      { stateKeyPrefix: "apps/demo" },
      `${TF}/envs/dev/versions.tf`,
      '"apps/demo/dev/terraform.tfstate"',
    ],
    [
      { region: "neon:aws-eu-central-1,neon:prd:aws-us-east-2" },
      `${TF}/envs/prd/main.tf`,
      '"aws-us-east-2"',
    ],
    [
      { region: "neon:aws-eu-central-1,neon:prd:aws-us-east-2" },
      `${TF}/envs/dev/main.tf`,
      '"aws-eu-central-1"',
    ],
    [
      { region: "state:weur" },
      `${TF}/bootstrap/main.tf`,
      'location   = "weur"',
    ],
    [{ namePrefix: "acme" }, `${TF}/bootstrap/main.tf`, '"acme-tfstate"'],
    [
      { keysDir: "/srv/keys" },
      `${TF}/bin/tf`,
      `keys_dir="\${DEMO_KEYS_DIR:-/srv/keys}"`,
    ],
    [
      { keysPrefix: "ACME_" },
      `${TF}/bin/tf`,
      "key_path() { printf '%s/.ACME_%s'",
    ],
    [
      { rootTokenFile: "~/secrets/cf-root" },
      `${TF}/bin/tf`,
      '"$HOME/secrets/cf-root"',
    ],
    [{ terraformBinary: "tofu" }, `${TF}/bin/tf`, 'exec "tofu" "$@"'],
    [
      { terraformBinary: "tofu" },
      `${TF}/bin/write-token-keys`,
      'outputs="$("tofu" -chdir=',
    ],
    [{ appRole: "runtime" }, `${TF}/envs/dev/main.tf`, 'role_name = "runtime"'],
    [
      { terraformVersion: ">= 1.12, < 2.0" },
      `${TF}/envs/dev/versions.tf`,
      '">= 1.12, < 2.0"',
    ],
    [
      { providerVersions: "neon:~> 0.19.0" },
      `${TF}/modules/neon/versions.tf`,
      '"~> 0.19.0"',
    ],
    [
      { providerSources: "neon:neondatabase/neon" },
      `${TF}/envs/dev/versions.tf`,
      'source  = "neondatabase/neon"',
    ],
    [
      { postgresVersion: "17,prd:16" },
      `${TF}/envs/prd/main.tf`,
      "pg_version    = 16",
    ],
    [{ neonOrgId: "org-abc-123" }, `${TF}/envs/dev/main.tf`, '"org-abc-123"'],
    [
      { neonBranchName: "main" },
      `${TF}/envs/dev/main.tf`,
      'branch_name   = "main"',
    ],
    [
      { neonOwnerRole: "migrator" },
      `${TF}/envs/dev/main.tf`,
      'owner_role    = "migrator"',
    ],
    [
      { neonComputeUnits: "0.25-1,prd:1-4" },
      `${TF}/envs/prd/main.tf`,
      "autoscaling_max_cu = 4",
    ],
    [
      { neonHistoryRetentionSeconds: "86400" },
      `${TF}/envs/dev/main.tf`,
      "history_retention_seconds = 86400",
    ],
    [
      { preventDestroy: "true,dev:false" },
      `${TF}/envs/dev/main.tf`,
      'source = "../../modules/neon-destroyable"',
    ],
  ];

  test.each(cases)("%p", async (answers, path, expected) => {
    await run(ctx, withTerraform(), { answers: { terraform: answers } });
    expect(await ctx.read(path)).toContain(expected);
  });

  test("preventDestroy=false drops every lifecycle guard", async () => {
    await run(ctx, withTerraform(), {
      answers: { terraform: { preventDestroy: "false" } },
    });
    expect(await read("modules/neon-destroyable/main.tf")).not.toContain(
      "prevent_destroy",
    );
    expect(await exists("modules/neon/main.tf")).toBe(false);
    expect(await read("bootstrap/main.tf")).not.toContain("prevent_destroy");
  });

  test("the app buckets are guarded per environment too", async () => {
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {
        "backend-workers": WORKERS,
        terraform: { preventDestroy: "true,dev:false" },
      },
    });
    expect(await read("modules/r2/main.tf")).toContain(
      "prevent_destroy = true",
    );
    expect(await read("modules/r2-destroyable/main.tf")).not.toContain(
      "prevent_destroy",
    );
    expect(await read("envs/dev/main.tf")).toContain(
      'source = "../../modules/r2-destroyable"',
    );
  });

  test("hyperdriveCaching, r2 regions, r2BucketSuffix and tokens reach the edge resources", async () => {
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {
        "backend-workers": WORKERS,
        terraform: {
          hyperdriveCaching: "false,prd:true",
          region: "r2:weur,r2:prd:enam",
          r2BucketSuffix: "media",
          tokens: "workers,hyperdrive,r2,deploy:dev,deploy:prd",
        },
      },
    });
    const dev = await read("envs/dev/main.tf");
    expect(dev).toContain("caching_disabled = true");
    expect(dev).toContain('"demo-dev-media"');
    expect(dev).toContain('location   = "weur"');
    const prd = await read("envs/prd/main.tf");
    expect(prd).toContain("caching_disabled = false");
    expect(prd).toContain('location   = "enam"');
    const tokens = await read("bootstrap/tokens.tf");
    expect(tokens).not.toContain("demo-plan");
    expect(tokens).toContain('name = "demo-deploy-dev"');
    expect(tokens).toContain("deploy_prd = {");
  });
});

describe("invalid answers fail before anything is written", () => {
  const cases: readonly (readonly [Answers, string])[] = [
    [{ environments: "" }, "terraform: environments must be"],
    [{ environments: "dev,dev" }, "terraform: environments lists dev twice."],
    [
      { topLevelEnvironment: "stg" },
      "terraform: topLevelEnvironment is stg, which is not one of",
    ],
    [{ dir: "../elsewhere" }, "terraform: dir must be"],
    [{ envsDir: "modules/envs" }, "terraform: envsDir must not start with"],
    [{ keysDir: "~/keys;rm -rf" }, "terraform: keysDir must be"],
    [{ terraformBinary: "tofu; rm" }, "terraform: terraformBinary must be"],
    [{ region: "r2:mars" }, "terraform: region r2 must be one of"],
    [{ region: "s3:eu-west-1" }, "terraform: region must be"],
    [{ region: "neon:qa:aws-eu-central-1" }, "names qa, which is not one of"],
    [{ neonComputeUnits: "4-1" }, "has a minimum above its maximum"],
    [
      { neonComputeUnits: "qa:1-2" },
      "names qa, which is not one of terraform.environments",
    ],
    [{ namePrefix: "a".repeat(60) }, "over the 63 buckets allow"],
    [{ stateBucket: "a".repeat(64) }, "terraform: stateBucket must be"],
    [{ namePrefix: "a".repeat(56) }, "makes the bucket name"],
    [
      { postgresVersion: "12" },
      "terraform: postgresVersion must be from 14 to 18",
    ],
    [{ preventDestroy: "yes" }, "terraform: preventDestroy must be"],
    [{ providerVersions: "aws:~> 5.0" }, "terraform: providerVersions must be"],
    [{ retained: "dev:nothing" }, "terraform: retained must be"],
    [{ tokens: "admin" }, "terraform: tokens names admin"],
    [
      { tokens: "workers:dev,hyperdrive" },
      "terraform: tokens leaves out workers:prd, which the generated environment roots use",
    ],
    [{ edge: "none", database: "none" }, "Terraform has nothing to do"],
    [
      { stateBackend: "gcs" },
      "terraform: stateBackend must be one of r2, s3, local",
    ],
  ];

  test.each(cases)("%p", async (answers, message) => {
    await expect(
      run(ctx, withTerraform(["backend-workers"]), {
        answers: { terraform: answers, "backend-workers": WORKERS },
      }),
    ).rejects.toThrow(message);
    expect(await exists("envs/dev/versions.tf")).toBe(false);
  });

  test("tokens must include every job the roots use", async () => {
    await expect(
      run(ctx, withTerraform(["backend-workers"]), {
        answers: { "backend-workers": WORKERS, terraform: { tokens: "plan" } },
      }),
    ).rejects.toThrow(
      "terraform: tokens leaves out workers, hyperdrive, which the generated environment roots use",
    );
  });
});

describe("wiring to the observed modules", () => {
  const answers = {
    "backend-workers": WORKERS,
    db: { appRole: "app_user" },
    storage: { r2Jurisdiction: "eu" },
  };

  test("terraform applied before or after the Workers modules renders the same tree", async () => {
    await run(ctx, withTerraform(["backend-workers", "storage"]), { answers });
    const together = await tree();

    await freshProject();
    await run(ctx, withTerraform(), { answers });
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers,
      skipApplied: true,
      resolveModule,
    });
    expect(await tree()).toEqual(together);

    await freshProject();
    await run(ctx, modulesByIds([...API, "backend-workers", "storage"]), {
      answers,
    });
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers,
      skipApplied: true,
      resolveModule,
    });
    expect(await tree()).toEqual(together);
  });

  test("removing backend-workers stops managing its resources without destroying them", async () => {
    await freshProject(CTX_TARGET.disk);
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: { "backend-workers": WORKERS },
    });
    const [storage] = modulesByIds(["storage"]);
    const [workers] = modulesByIds(["backend-workers"]);
    if (!storage || !workers) throw new Error("modules missing");
    await revert(ctx, storage, { resolveModule });
    await revert(ctx, workers, { resolveModule });

    const main = await read("envs/dev/main.tf");
    expect(main).not.toContain('module "workers"');
    expect(main).not.toContain('module "hyperdrive"');
    expect(main).not.toContain('module "r2"');
    const providers = await read("envs/dev/providers.tf");
    for (const job of ["workers", "hyperdrive", "r2"]) {
      expect(providers).toContain(`alias     = "${job}"`);
      expect(await read("envs/dev/variables.tf")).toContain(
        `variable "cloudflare_${job}_token"`,
      );
      expect(await read("bootstrap/tokens.tf")).toContain(
        `name = "demo-${job}"`,
      );
    }
    expect(ctx.manifest.modules.terraform?.answers?.retained).toBe(
      "dev:r2,prd:r2,dev:workers/demo-backend-dev,dev:hyperdrive,prd:workers/demo-backend-prd,prd:hyperdrive",
    );
    for (const env of ["dev", "prd"]) {
      const envMain = await read(`envs/${env}/main.tf`);
      for (const module of [`worker_demo_backend_${env}`, "hyperdrive", "r2"]) {
        expect(envMain).toContain(
          `removed {\n  from = module.${module}\n  lifecycle {\n    destroy = false\n  }\n}`,
        );
      }
    }
    const kept = warnings.filter((warning) =>
      warning.includes("no longer manages"),
    );
    expect(kept).toHaveLength(6);
    expect(kept).toContain(
      `terraform: ${TF}/envs/prd no longer manages module.worker_demo_backend_prd (workers/demo-backend-prd): the next apply stops tracking it and leaves it in place. Once that apply has run, drop prd:workers/demo-backend-prd from terraform.retained. To destroy it instead, add prd:workers/demo-backend-prd to terraform.release first.`,
    );
    expect(
      warnings.filter((warning) => warning.includes("database owner")),
    ).toHaveLength(1);
    expect(await exists("modules/workers/main.tf")).toBe(false);
  });

  test("retiring the kept parts removes their providers, variables and tokens", async () => {
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": WORKERS },
    });
    const [workers] = modulesByIds(["backend-workers"]);
    if (!workers) throw new Error("backend-workers missing");
    await revert(ctx, workers, { resolveModule });
    expect(await read("envs/dev/providers.tf")).toContain(
      'alias     = "workers"',
    );

    await run(ctx, withTerraform(), {
      answers: { terraform: { retained: "" } },
      skipApplied: true,
      forceIds: new Set(["terraform"]),
    });
    expect(await read("envs/dev/providers.tf")).not.toContain("cloudflare");
    expect(await exists("envs/dev/variables.tf")).toBe(false);
    expect(await exists("bootstrap/tokens.tf")).toBe(false);
  });

  test("an entry for an unlisted environment, or a release of a part not kept, is refused where anbase cannot drop it", () => {
    expect(() =>
      renderTree("demo", { retained: "qa:workers", environments: "dev" }, {}),
    ).toThrow("terraform: retained names qa:workers");
    expect(() =>
      renderTree("demo", { retained: "", release: "prd:r2" }, {}),
    ).toThrow(
      "terraform: release names prd:r2, which terraform.retained does not list",
    );
  });

  test("a release goes with its kept part, so a part that returns and leaves again is guarded", async () => {
    const setTerraform = (answers: Answers) =>
      run(ctx, withTerraform(["backend-workers"]), {
        answers: {
          terraform: { ...ctx.manifest.modules.terraform?.answers, ...answers },
        },
        skipApplied: true,
        forceIds: new Set(["terraform"]),
        resolveModule,
      });
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: { "backend-workers": WORKERS },
    });
    const [storage] = modulesByIds(["storage"]);
    if (!storage) throw new Error("storage missing");
    await revert(ctx, storage, { resolveModule });
    await setTerraform({ release: "prd:r2" });
    expect(await read("envs/prd/main.tf")).toContain(
      "from = module.r2\n  lifecycle {\n    destroy = true",
    );
    await setTerraform({ retained: "" });
    expect(ctx.manifest.modules.terraform?.answers?.release).toBe("");
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {},
      skipApplied: true,
      resolveModule,
    });
    await revert(ctx, storage, { resolveModule });
    expect(await read("envs/prd/main.tf")).toContain(
      "from = module.r2\n  lifecycle {\n    destroy = false",
    );
  });

  test("a kept part that comes back drops its release too, and warns to import", async () => {
    await freshProject(CTX_TARGET.disk);
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: { "backend-workers": WORKERS },
    });
    const [storage] = modulesByIds(["storage"]);
    if (!storage) throw new Error("storage missing");
    await revert(ctx, storage, { resolveModule });
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {
        terraform: {
          ...ctx.manifest.modules.terraform?.answers,
          release: "prd:r2",
        },
      },
      skipApplied: true,
      forceIds: new Set(["terraform"]),
      resolveModule,
    });
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: {},
      skipApplied: true,
      resolveModule,
    });
    expect(ctx.manifest.modules.terraform?.answers?.retained).toBe("");
    expect(ctx.manifest.modules.terraform?.answers?.release).toBe("");
    expect(
      warnings.some((warning) =>
        warning.startsWith(
          `terraform: ${TF}/envs/prd manages module.r2 (r2) again.`,
        ),
      ),
    ).toBe(true);
  });

  test("an app role kept without its Neon project is never destroyed: it goes with the project", () => {
    const files = renderTree(
      "demo",
      {
        database: "none",
        retained: "prd:neon,prd:app-role",
        release: "prd:app-role",
        preventDestroy: "false",
      },
      {},
    ).files;
    const main = files.get(`${TF}/envs/prd/main.tf`) ?? "";
    expect(main).toContain(
      "from = module.neon\n  lifecycle {\n    destroy = true",
    );
    expect(main).toContain(
      "from = module.postgres\n  lifecycle {\n    destroy = false",
    );
  });

  test("removing the client Worker while the backend stays keeps it, per Worker", async () => {
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": WORKERS },
    });
    const tf = ctx.manifest.modules.terraform?.answers ?? {};
    const before = renderTree("demo", tf, {
      "backend-workers": WORKERS,
      "cloudflare-workers": WORKERS,
    });
    const after = renderTree(
      "demo",
      { ...tf, retained: "prd:workers/demo-client-prd" },
      { "backend-workers": WORKERS },
    );
    const beforeMain = before.files.get(`${TF}/envs/prd/main.tf`) ?? "";
    expect(beforeMain).toContain('module "worker_demo_backend_prd" {');
    expect(beforeMain).toContain('module "worker_demo_client_prd" {');
    expect(
      droppedParts(
        before,
        renderTree("demo", tf, { "backend-workers": WORKERS }),
      ),
    ).toEqual(["dev:workers/demo-client-dev", "prd:workers/demo-client-prd"]);
    const afterMain = after.files.get(`${TF}/envs/prd/main.tf`) ?? "";
    expect(afterMain).toContain('module "worker_demo_backend_prd" {');
    expect(afterMain).toContain(
      "from = module.worker_demo_client_prd\n  lifecycle {\n    destroy = false",
    );
  });

  test("a released part, or one in an unguarded environment, is destroyed", () => {
    const answers = {
      retained: "dev:r2,prd:r2,prd:workers",
      release: "prd:r2",
      preventDestroy: "true,dev:false",
    };
    const files = renderTree("demo", answers, {}).files;
    const dev = files.get(`${TF}/envs/dev/main.tf`) ?? "";
    const prd = files.get(`${TF}/envs/prd/main.tf`) ?? "";
    expect(dev).toContain(
      "from = module.r2\n  lifecycle {\n    destroy = true",
    );
    expect(prd).toContain(
      "from = module.r2\n  lifecycle {\n    destroy = true",
    );
    expect(prd).toContain(
      "from = module.workers\n  lifecycle {\n    destroy = false",
    );
  });

  test("database=none on a guarded environment leaves the project and role in place", async () => {
    await run(ctx, withTerraform(), {
      answers: { db: { appRole: "app_user" } },
    });
    await run(ctx, withTerraform(), {
      answers: { terraform: { database: "none" } },
      skipApplied: true,
      forceIds: new Set(["terraform"]),
    });
    const main = await read("envs/prd/main.tf");
    expect(main).not.toContain('module "neon"');
    expect(main).toContain(
      "from = module.neon\n  lifecycle {\n    destroy = false",
    );
    expect(main).toContain(
      "from = module.postgres\n  lifecycle {\n    destroy = false",
    );
    const providers = await read("envs/prd/providers.tf");
    expect(providers).toContain('provider "neon" {}');
    expect(providers).not.toContain('provider "postgresql"');
    expect(await read("envs/prd/versions.tf")).toContain("cyrilgdn/postgresql");
  });

  test("a kept part that comes back is dropped from retained", async () => {
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": WORKERS },
    });
    const [workers] = modulesByIds(["backend-workers"]);
    if (!workers) throw new Error("backend-workers missing");
    await revert(ctx, workers, { resolveModule });
    expect(ctx.manifest.modules.terraform?.answers?.retained).not.toBe("");
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": WORKERS },
      skipApplied: true,
      resolveModule,
    });
    expect(ctx.manifest.modules.terraform?.answers?.retained).toBe("");
    expect(await read("envs/dev/main.tf")).not.toContain("removed {");
  });

  test("dropping db.appRole keeps the postgresql provider for the role", async () => {
    await run(ctx, withTerraform(), {
      answers: { db: { appRole: "app_user" } },
    });
    await run(ctx, withTerraform(), {
      answers: { db: { appRole: "" } },
      skipApplied: true,
      forceIds: new Set(["db"]),
      resolveModule,
    });
    expect(await read("envs/dev/main.tf")).not.toContain('module "postgres"');
    const providers = await read("envs/dev/providers.tf");
    expect(providers).toContain('provider "postgresql"');
    const versions = await read("envs/dev/versions.tf");
    expect(versions).toContain("cyrilgdn/postgresql");
    expect(versions).toContain("hashicorp/random");
    expect(ctx.manifest.modules.terraform?.answers?.retained).toBe(
      "dev:app-role,prd:app-role",
    );
  });

  test("a file the project edited is kept, and the change reported", async () => {
    await run(ctx, withTerraform(), {});
    const path = `${TF}/envs/dev/main.tf`;
    const edited = `${await ctx.read(path)}# ours\n`;
    await ctx.write(path, edited, { overwrite: true });
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": WORKERS },
      skipApplied: true,
      resolveModule,
    });
    expect(await ctx.read(path)).toBe(edited);
    expect(warnings).toContain(
      `${path} has local changes; leaving it untouched.`,
    );
    expect(await read("envs/prd/main.tf")).toContain('"demo-backend-prd"');
  });
});

describe("re-applying and removing", () => {
  test("dropping an environment leaves its root and the shared modules and scripts it uses", async () => {
    await freshProject(CTX_TARGET.disk);
    const answers = {
      "backend-workers": { environments: "dev" },
      terraform: { topLevelEnvironment: "prd" },
    };
    await run(ctx, withTerraform(["backend-workers", "storage"]), { answers });
    const before = await tree();
    expect(await read("envs/prd/main.tf")).toContain('"demo-backend" = {');
    await run(ctx, withTerraform(["backend-workers", "storage"]), {
      answers: { terraform: { environments: "dev" } },
      skipApplied: true,
      forceIds: new Set(["terraform"]),
      resolveModule,
    });
    const after = await tree();
    for (const path of Object.keys(before)) {
      const keptOrRegenerated = path in after;
      expect({ path, keptOrRegenerated }).toEqual({
        path,
        keptOrRegenerated: true,
      });
    }
    expect(warnings).toContain(
      `${TF}/envs/prd is no longer generated and was left in place, with the shared modules and scripts it uses: run terraform destroy there if its resources should go, then delete the directory.`,
    );
  });

  test("moving dir keeps the old tree, scripts included", async () => {
    await run(ctx, withTerraform(), {});
    const before = await tree();
    await run(ctx, withTerraform(), {
      answers: { terraform: { dir: "ops/tf" } },
      skipApplied: true,
      forceIds: new Set(["terraform"]),
    });
    expect(await tree()).toEqual(before);
    expect(await ctx.exists("ops/tf/bin/tf")).toBe(true);
  });

  test("changing an input rewrites the unedited files and adds the new root", async () => {
    await run(ctx, withTerraform(), {});
    await run(ctx, withTerraform(), {
      answers: {
        terraform: { environments: "dev,stg,prd", postgresVersion: "16" },
      },
      skipApplied: true,
      forceIds: new Set(["terraform"]),
    });
    expect(await read("envs/stg/main.tf")).toContain('"demo-stg"');
    expect(await read("envs/dev/main.tf")).toContain("pg_version    = 16");
  });

  test("remove deletes the unedited files and keeps state and edits", async () => {
    await run(ctx, withTerraform(), {});
    await ctx.write(`${TF}/bootstrap/terraform.tfstate`, "{}\n");
    const edited = `${await read("envs/prd/main.tf")}# ours\n`;
    await ctx.write(`${TF}/envs/prd/main.tf`, edited, { overwrite: true });
    const [terraform] = modulesByIds(["terraform"]);
    if (!terraform) throw new Error("no terraform module");
    await revert(ctx, terraform, { resolveModule });

    expect(Object.keys(await tree())).toEqual([
      `${TF}/bootstrap/terraform.tfstate`,
      `${TF}/envs/prd/main.tf`,
    ]);
    expect(ctx.manifest.modules.terraform).toBeUndefined();
  });
});

describe("roots and the state bucket moving", () => {
  test("moving the environment roots keeps what leaves them, and says the old roots share state", async () => {
    await freshProject(CTX_TARGET.disk);
    await run(ctx, withTerraform(), {});
    await run(ctx, withTerraform(), {
      answers: {
        terraform: {
          ...ctx.manifest.modules.terraform?.answers,
          envsDir: "roots",
          database: "none",
          edge: "cloudflare",
        },
      },
      skipApplied: true,
      forceIds: new Set(["terraform"]),
      resolveModule,
    });
    expect(ctx.manifest.modules.terraform?.answers?.retained).toBe(
      "dev:neon,prd:neon",
    );
    expect(await ctx.read(`${TF}/roots/prd/main.tf`)).toContain(
      "from = module.neon\n  lifecycle {\n    destroy = false",
    );
    expect(await ctx.exists(`${TF}/envs/prd/main.tf`)).toBe(true);
    expect(warnings).toContain(
      `${TF}/envs/prd moved to ${TF}/roots/prd, which uses the same remote state: never run terraform in ${TF}/envs/prd (a destroy there destroys what ${TF}/roots/prd manages). Initialise ${TF}/roots/prd with bin/tf -chdir=${TF}/roots/prd init, then delete ${TF}/envs/prd.`,
    );
  });

  test("leaving R2 state lets go of the guarded state bucket instead of destroying it", async () => {
    await freshProject(CTX_TARGET.disk);
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: { "backend-workers": WORKERS },
    });
    await run(ctx, withTerraform(["backend-workers"]), {
      answers: {
        terraform: {
          ...ctx.manifest.modules.terraform?.answers,
          stateBackend: "s3",
        },
      },
      skipApplied: true,
      forceIds: new Set(["terraform"]),
      resolveModule,
    });
    const main = await read("bootstrap/main.tf");
    expect(main).not.toContain('resource "cloudflare_r2_bucket"');
    expect(main).toContain(
      "from = cloudflare_r2_bucket.tfstate\n  lifecycle {\n    destroy = false",
    );
    expect(
      warnings.some((warning) =>
        warning.includes("no longer manages the state bucket"),
      ),
    ).toBe(true);
  });

  test("removing terraform with parts still waiting for an apply says so", async () => {
    await freshProject(CTX_TARGET.disk);
    await run(ctx, withTerraform(), {
      answers: { terraform: { retained: "prd:neon", database: "none" } },
    });
    const [terraform] = modulesByIds(["terraform"]);
    if (!terraform) throw new Error("no terraform module");
    await revert(ctx, terraform, { resolveModule });
    expect(
      warnings.some((warning) =>
        warning.includes("prd:neon still had removed blocks"),
      ),
    ).toBe(true);
  });
});

describe("guards and the adapter catalog", () => {
  test("the state bucket is guarded while any environment is, unless state:<value> says otherwise", () => {
    const guarded = (preventDestroy: string) =>
      resolveTerraformSettings("demo", { preventDestroy }).stateBucketGuarded;
    expect(guarded("true")).toBe(true);
    expect(guarded("false,prd:true")).toBe(true);
    expect(guarded("false")).toBe(false);
    expect(guarded("true,state:false")).toBe(false);
    expect(() =>
      resolveTerraformSettings("demo", { environments: "state" }),
    ).toThrow("cannot name an environment state");
  });

  test("two adapters declaring one part or region target fail at load", () => {
    expect(checkUnique("part", ["workers", "neon"])).toEqual([
      "workers",
      "neon",
    ]);
    expect(() => checkUnique("part", ["workers", "workers"])).toThrow(
      "terraform: two adapters declare the part workers.",
    );
  });

  test("the contract other modules read resolves paths and names from the answers", () => {
    const contract = resolveTerraformContract("demo", {
      dir: "ops/tf",
      envsDir: "roots",
      keysPrefix: "ACME_",
      terraformBinary: "tofu",
    });
    expect(contract.scriptPath("tf")).toBe("ops/tf/bin/tf");
    expect(contract.scriptPath("ciKeys")).toBe("ops/tf/bin/ci-keys");
    expect(contract.rootPath("prd")).toBe("ops/tf/roots/prd");
    expect(contract.keysDirVariable).toBe("ACME_KEYS_DIR");
    expect(contract.tokenFileVariable).toBe("ACME_CLOUDFLARE_API_TOKEN_FILE");
    expect(contract.terraformBinary).toBe("tofu");
    expect(tokenKeyName(tokenKey("deploy", "us-east"))).toBe(
      "CLOUDFLARE_DEPLOY_US_EAST_API_TOKEN",
    );
    expect(TERRAFORM_OUTPUTS.ownerDatabaseUrl).toBe("owner_database_url");
  });

  test("the contract exports the key names and token jobs the scripts use", () => {
    expect(TERRAFORM_KEYS.cloudflareAccountId).toBe("CLOUDFLARE_ACCOUNT_ID");
    expect(TERRAFORM_KEYS.neonApiKey).toBe("NEON_API_KEY");
    expect(TERRAFORM_KEYS.r2State.rw).toEqual({
      accessKeyId: "R2_STATE_ACCESS_KEY_ID",
      secretAccessKey: "R2_STATE_SECRET_ACCESS_KEY",
    });
    expect(TERRAFORM_KEYS.r2State.ro).toEqual({
      accessKeyId: "R2_STATE_RO_ACCESS_KEY_ID",
      secretAccessKey: "R2_STATE_RO_SECRET_ACCESS_KEY",
    });
    expect([...TOKEN_JOBS]).toEqual([
      "workers",
      "hyperdrive",
      "r2",
      "plan",
      "deploy",
    ]);
    expect(STATE_REGION_TARGET).toBe("state");
  });

  test("the contract parses recorded answers the way terraform does", () => {
    expect(parseTokensAnswer("", ["dev"])).toBeUndefined();
    expect(parseTokensAnswer("plan,deploy:prd", ["dev", "prd"])).toEqual([
      { job: "plan", environment: undefined },
      { job: "deploy", environment: "prd" },
    ]);
    expect(() => parseTokensAnswer("deploy:stg", ["dev"])).toThrow();
    expect(() => parseTokensAnswer("Deploy", ["dev"])).toThrow();

    const regions = parseRegionAnswer("state:weur", ["dev"], "r2");
    expect(regions.state).toBe("weur");
    expect(() => parseRegionAnswer("state:mars", ["dev"], "r2")).toThrow();

    expect(parseProviderSourcesAnswer("cloudflare:example/cloudflare")).toEqual(
      new Map([["cloudflare", "example/cloudflare"]]),
    );
    expect(() => parseProviderSourcesAnswer("nope:a/b")).toThrow();
  });

  test("the contract parses postgresVersion and checks recorded answers the way terraform does", () => {
    const versions = parsePostgresVersionAnswer("16,prd:17", ["dev", "prd"]);
    expect(versions.fallback).toBe(16);
    expect(versions.overrides.get("prd")).toBe(17);
    expect(parsePostgresVersionAnswer("", ["dev"]).fallback).toBe(17);
    expect(() => parsePostgresVersionAnswer("13", ["dev"])).toThrow(
      "from 14 to 18",
    );
    expect(() => parsePostgresVersionAnswer("stg:16", ["dev"])).toThrow();

    expect(() =>
      checkTerraformAnswers({ environments: "dev,prd", stateBackend: "s3" }),
    ).not.toThrow();
    expect(() => checkTerraformAnswers({ stateBackend: "gcs" })).toThrow(
      AnswerError,
    );
    expect(() => checkTerraformAnswers({ keysPrefix: "lower" })).toThrow(
      AnswerError,
    );
    // A key no terraform answer declares is ignored, as for every module.
    expect(() => checkTerraformAnswers({ nope: "x" })).not.toThrow();
    expect(ACCOUNT_ID_KEY).toBe("CLOUDFLARE_ACCOUNT_ID");

    const contract = resolveTerraformContract("demo", {
      environments: "dev,stg",
      keysDir: "~/.keys/demo",
    });
    expect(contract.keysDir).toBe("$HOME/.keys/demo");
    expect(contract.environments).toEqual(["dev", "stg"]);
  });
});

describe("generated HCL", () => {
  const terraform = Bun.which("terraform");

  test.skipIf(terraform === null)(
    "is already terraform fmt clean",
    async () => {
      await run(ctx, withTerraform(["backend-workers", "storage"]), {
        answers: {
          "backend-workers": {
            environments: "dev,prd",
            observabilitySampling: "0.5",
          },
          db: { appRole: "app_user" },
          terraform: {
            topLevelEnvironment: "prd",
            neonComputeUnits: "0.25-1",
            preventDestroy: "true,dev:false",
            region: "neon:aws-eu-central-1,r2:weur,state:weur",
          },
        },
      });
      const check = Bun.spawnSync([
        terraform ?? "terraform",
        "fmt",
        "-check",
        "-recursive",
        join(dir, TF),
      ]);
      expect(check.stdout.toString()).toBe("");
      expect(check.exitCode).toBe(0);
    },
  );

  test("a quoted value holding ${ or %{ is escaped, never read as a template", () => {
    const text = hclFile([
      block("locals", [], [attr("a", `x\${y}`), attr("bb", "%{z}")]),
    ]);
    expect(text).toBe('locals {\n  a  = "x$${y}"\n  bb = "%%{z}"\n}\n');
  });
});
