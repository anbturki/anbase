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
  revert,
  run,
} from "@anbase/scaffold";
import { defaultAnswers, withDefaultAnswers } from "../src/answers";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { LINT_SCRIPT } from "../src/modules/biome";
import { GITHUB_ACTIONS_DEFAULTS } from "../src/modules/github-actions/answers";
import {
  CHECK_SCRIPTS,
  WORKFLOW_KINDS,
} from "../src/modules/github-actions/constants";
import { ACTION_PINS } from "../src/modules/github-actions/pins";
import { DEFAULT_SETUP_SCRIPT } from "../src/modules/github-actions/providers/github/validate";
import { renderCi } from "../src/modules/github-actions/render";
import type { SiblingAnswers } from "../src/modules/github-actions/siblings";
import { ROOT_SCRIPTS } from "../src/modules/turborepo";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];
const ACTIONS: BuiltInModuleId = "github-actions";
const WORKFLOWS = ".github/workflows";
const SETUP = DEFAULT_SETUP_SCRIPT;
const OK = { stdout: "", stderr: "", exitCode: 0 };

let dir = "";
let ctx: Ctx;
let warnings: string[];

async function freshProject(
  target: CtxTarget = CTX_TARGET.render,
): Promise<void> {
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-actions-"));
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

/** Every file under .github, by path from the project root. */
async function generated(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  let files: string[] = [];
  try {
    files = walk(join(dir, ".github"));
  } catch {
    return out;
  }
  for (const file of files.sort()) {
    out[relative(dir, file)] = await Bun.file(file).text();
  }
  return out;
}

async function workflow(name: string): Promise<string> {
  return ctx.read(`${WORKFLOWS}/${name}.yml`);
}

function modules(ids: readonly BuiltInModuleId[]) {
  return modulesByIds([...ids]);
}

async function apply(
  ids: readonly BuiltInModuleId[],
  answers: Record<string, Answers> = {},
): Promise<void> {
  const list = modules(ids);
  await run(ctx, list, { answers: withDefaultAnswers(list, answers) });
}

function defaults(id: BuiltInModuleId, extra: Answers = {}): Answers {
  const [module] = modulesByIds([id]);
  if (!module) throw new Error(`no module ${id}`);
  return { ...defaultAnswers(module), ...extra };
}

const WORKER_ENVIRONMENTS = { environments: "dev,prd" };

/** Every observed module present, as the manifest would record them. */
function fullSiblings(overrides: SiblingAnswers = {}): SiblingAnswers {
  return {
    anbase: defaults("anbase", { registry: "npm" }),
    biome: {},
    turborepo: defaults("turborepo"),
    db: defaults("db", { appRole: "app_user" }),
    terraform: defaults("terraform"),
    "backend-workers": defaults("backend-workers", WORKER_ENVIRONMENTS),
    "cloudflare-workers": defaults("cloudflare-workers", WORKER_ENVIRONMENTS),
    ...overrides,
  };
}

function renderFull(answers: Answers = {}, siblings = fullSiblings()) {
  return renderCi("demo", defaults(ACTIONS, answers), siblings);
}

function file(files: ReadonlyMap<string, string>, name: string): string {
  const content = files.get(`${WORKFLOWS}/${name}.yml`);
  if (content === undefined) throw new Error(`${name}.yml not rendered`);
  return content;
}

type Parsed = Record<string, unknown>;

function isRecord(value: unknown): value is Parsed {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parse(text: string): Parsed {
  const parsed: unknown = Bun.YAML.parse(text);
  if (!isRecord(parsed)) throw new Error("not a mapping");
  return parsed;
}

function jobs(text: string): Record<string, Parsed> {
  const out: Record<string, Parsed> = {};
  const all = parse(text).jobs;
  if (!isRecord(all)) throw new Error("no jobs");
  for (const [id, job] of Object.entries(all)) {
    if (isRecord(job)) out[id] = job;
  }
  return out;
}

describe("github-actions with no answers", () => {
  test("an api project gets ci and the setup script: lint, a Postgres service and migrations", async () => {
    await apply([...API, ACTIONS]);
    expect(Object.keys(await generated())).toEqual([
      SETUP,
      `${WORKFLOWS}/ci.yml`,
    ]);
    const ci = await workflow("ci");
    expect(ci).toContain("image: postgres:17-alpine");
    expect(ci).toContain(
      "DATABASE_URL: postgres://postgres:postgres@localhost:5432/app",
    );
    expect(ci).toContain("run: bun run db:migrate");
    expect(ci).toContain(`run: bun run ${LINT_SCRIPT}`);
    expect(ci).not.toContain("bun run typecheck");
    expect(ci).toContain("bun-version-file: package.json");
    expect(ci).toContain("runs-on: ubuntu-24.04");
    expect(ci).toContain("timeout-minutes: 20");
    expect(ci).toContain("run: bun install --frozen-lockfile");
    expect(ci).not.toContain("secrets.");
  });

  test("the project's Verdaccio registry is reported on a run on the project", async () => {
    await freshProject(CTX_TARGET.disk);
    await apply([...API, ACTIONS], { anbase: { registry: "verdaccio" } });
    const registry = warnings.filter((warning) =>
      warning.includes(
        "anbase upgrade anbase --answer anbase.registry=npm --apply",
      ),
    );
    expect(registry).toHaveLength(1);
    expect(await workflow("ci")).toContain(
      "Require a registry the runner can reach",
    );
  });

  test("every module present gives all four workflows", () => {
    const { files } = renderFull();
    expect([...files.keys()].sort()).toEqual(
      [
        SETUP,
        ...WORKFLOW_KINDS.map((kind) => `${WORKFLOWS}/${kind}.yml`),
      ].sort(),
    );
  });

  test("the check scripts are the root scripts biome and turborepo add", () => {
    const scripts: string[] = [...CHECK_SCRIPTS];
    expect(scripts.sort()).toEqual(
      [
        LINT_SCRIPT,
        ...Object.keys(ROOT_SCRIPTS).filter((s) => s !== "dev"),
      ].sort(),
    );
  });

  test("resolves every default from the one defaults table", () => {
    expect(defaults(ACTIONS)).toEqual({ ...GITHUB_ACTIONS_DEFAULTS });
  });
});

describe("security properties of every generated workflow", () => {
  const rendered = renderFull({ applyReviewers: "octocat" });
  const workflows = [...rendered.files].filter(([path]) =>
    path.startsWith(WORKFLOWS),
  );
  const pins = Object.values(ACTION_PINS);

  test.each(workflows)(
    "%s pins every action to a full commit SHA with its version",
    (_path, text) => {
      const uses = text.match(/uses: \S+/g) ?? [];
      expect(uses.length).toBeGreaterThan(0);
      for (const line of uses) {
        const local = line.startsWith("uses: ./");
        if (local) continue;
        const pin = pins.find(
          (candidate) =>
            line === `uses: ${candidate.repository}@${candidate.sha}`,
        );
        expect(pin).toBeDefined();
        expect(text).toContain(`${line} # ${pin?.version}`);
        expect(line).toMatch(/@[0-9a-f]{40}$/);
      }
    },
  );

  test.each(workflows)(
    "%s grants no token scope at the top and read-only contents per job",
    (_path, text) => {
      expect(parse(text).permissions).toEqual({});
      for (const job of Object.values(jobs(text))) {
        expect(job.permissions).toEqual({ contents: "read" });
      }
    },
  );

  test.each(workflows)(
    "%s never expands an event payload or an input inside a script",
    (_path, text) => {
      for (const job of Object.values(jobs(text))) {
        const steps = Array.isArray(job.steps) ? job.steps : [];
        for (const step of steps) {
          const script =
            isRecord(step) && typeof step.run === "string" ? step.run : "";
          expect(script).not.toContain(`\${{`);
        }
      }
    },
  );

  test.each(workflows)(
    "%s names no secret with the GITHUB_ prefix and never falls back to GITHUB_TOKEN",
    (_path, text) => {
      expect(text).not.toMatch(/secrets\.GITHUB_/);
      expect(text).not.toContain("GITHUB_TOKEN");
      for (const [, name] of text.matchAll(
        /^ {6}(\w+):\n {8}required: true/gm,
      )) {
        expect(name?.startsWith("GITHUB_")).toBe(false);
      }
    },
  );

  test.each(workflows)(
    "%s checks out without persisting the token",
    (_path, text) => {
      const checkouts = text.match(/uses: actions\/checkout@/g) ?? [];
      const persisted = text.match(/persist-credentials: false/g) ?? [];
      expect(persisted.length).toBe(checkouts.length);
    },
  );

  test("a gate variable that would start with a digit is refused", () => {
    const siblings = fullSiblings({
      "backend-workers": defaults("backend-workers", { environments: "1st" }),
      "cloudflare-workers": undefined,
    });
    expect(() =>
      renderFull({ deployGateVariable: "{ENV}_ON" }, siblings),
    ).toThrow("the variable 1ST_ON is a name GitHub refuses");
  });

  test("a secret name GitHub refuses is refused before anything is written", () => {
    expect(() =>
      renderFull({ secretNames: "NEON_API_KEY:GITHUB_NEON" }),
    ).toThrow("the secret GITHUB_NEON is a name GitHub refuses");
  });
});

describe("closed-set answers", () => {
  test("workflows lists exactly the ones generated", () => {
    const { files } = renderFull({ workflows: "ci,tf-plan" });
    expect(
      [...files.keys()].filter((p) => p.startsWith(WORKFLOWS)).sort(),
    ).toEqual([`${WORKFLOWS}/ci.yml`, `${WORKFLOWS}/tf-plan.yml`]);
    expect(file(files, "tf-plan")).not.toContain("tf-apply.yml");
  });

  test("tf-plan and tf-apply need terraform on remote state, deploy a Workers module", () => {
    const withoutTerraform = fullSiblings({ terraform: undefined });
    expect(() =>
      renderFull({ workflows: "tf-apply" }, withoutTerraform),
    ).toThrow(
      "lists tf-apply, which needs the terraform module with remote state",
    );
    const local = fullSiblings({
      terraform: defaults("terraform", { stateBackend: "local" }),
    });
    const derived = renderFull({}, local);
    expect(derived.files.has(`${WORKFLOWS}/tf-plan.yml`)).toBe(false);
    expect(derived.warnings.join("\n")).toContain(
      "terraform.stateBackend is local",
    );
    const noWorkers = fullSiblings({
      "backend-workers": undefined,
      "cloudflare-workers": undefined,
    });
    expect(() => renderFull({ workflows: "deploy" }, noWorkers)).toThrow(
      "lists deploy",
    );
  });

  test.each([...CHECK_SCRIPTS])(
    "checks=%s runs that script alone",
    (script) => {
      const ci = file(renderFull({ checks: script }).files, "ci");
      for (const other of CHECK_SCRIPTS) {
        expect(ci.includes(`run: bun run ${other}\n`)).toBe(other === script);
      }
    },
  );

  test("checks=none runs no script, and the database checks run after migrating", () => {
    expect(file(renderFull({ checks: "none" }).files, "ci")).not.toContain(
      "run: bun run lint",
    );
    const ci = file(renderFull().files, "ci");
    const order = [
      "bun run lint",
      "bun run typecheck",
      "bun run db:migrate",
      "Give the app role a login",
      "bun run test",
      "bun run build",
    ];
    const positions = order.map((text) => ci.indexOf(text));
    expect(positions.every((position) => position > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  test("s3 state reads the AWS variables, neon none drops the Neon key, edge none the tokens", () => {
    const siblings = fullSiblings({
      terraform: defaults("terraform", {
        stateBackend: "s3",
        database: "none",
        edge: "none",
      }),
    });
    const plan = file(renderFull({}, siblings).files, "tf-plan");
    expect(plan).toContain(
      `AWS_ACCESS_KEY_ID: \${{ secrets.AWS_PLAN_ACCESS_KEY_ID }}`,
    );
    expect(plan).toContain(`AWS_REGION: \${{ vars.AWS_REGION }}`);
    expect(plan).not.toContain("NEON_API_KEY");
    expect(plan).not.toContain("CLOUDFLARE_PLAN_API_TOKEN");
    expect(plan).not.toContain("Write read-only credentials");
  });
});

describe("each answer changes what it names", () => {
  const cases: [Answers, string, string, string][] = [
    [
      { runner: "ubuntu-22.04" },
      "ci",
      "runs-on: ubuntu-24.04",
      "runs-on: ubuntu-22.04",
    ],
    [
      { bunVersion: "1.4.2" },
      "ci",
      "bun-version-file: package.json",
      'bun-version: "1.4.2"',
    ],
    [
      { terraformVersion: "1.14.3" },
      "tf-plan",
      'terraform_version: "1.16.4"',
      'terraform_version: "1.14.3"',
    ],
    [
      { timeoutMinutes: 30 },
      "ci",
      "timeout-minutes: 20",
      "timeout-minutes: 30",
    ],
    [
      { jobTimeouts: "deploy:45" },
      "deploy",
      "timeout-minutes: 20",
      "timeout-minutes: 45",
    ],
    [
      { postgresImage: "postgres:16-alpine" },
      "ci",
      "image: postgres:17-alpine",
      "image: postgres:16-alpine",
    ],
    [
      { secretPrefix: "APP_" },
      "tf-plan",
      "secrets.NEON_PLAN_API_KEY",
      "secrets.APP_NEON_PLAN_API_KEY",
    ],
    [
      { secretNames: "NEON_PLAN_API_KEY:NEON_READ" },
      "tf-plan",
      "secrets.NEON_PLAN_API_KEY",
      "secrets.NEON_READ",
    ],
    [
      { variableNames: "CLOUDFLARE_ACCOUNT_ID:CF_ACCOUNT" },
      "deploy",
      "vars.CLOUDFLARE_ACCOUNT_ID",
      "vars.CF_ACCOUNT",
    ],
    [
      { deployGateVariable: "SHIP_{ENV}" },
      "deploy",
      "vars.DEPLOY_DEV_ENABLED",
      "vars.SHIP_DEV",
    ],
    [
      { deployEnvironment: "cf-{env}" },
      "deploy",
      "environment: dev",
      "environment: cf-dev",
    ],
    [
      { applyEnvironment: "infra-{env}" },
      "tf-apply",
      "environment: terraform-dev",
      "environment: infra-dev",
    ],
    [
      { branches: "stable,release" },
      "tf-apply",
      "refs/heads/main",
      "refs/heads/stable",
    ],
    [
      { deploySecrets: "SENTRY_AUTH" },
      "deploy",
      "run: bun run deploy:dev",
      `SENTRY_AUTH: \${{ secrets.SENTRY_AUTH }}`,
    ],
    [{ deployVariables: "none" }, "deploy", "NEXT_PUBLIC_API_URL", ""],
  ];

  test.each(cases)("%p changes %s", (answers, name, before, after) => {
    const defaultText = file(renderFull().files, name);
    const changed = file(renderFull(answers).files, name);
    expect(defaultText).toContain(before);
    if (after === "") expect(changed).not.toContain(before);
    else expect(changed).toContain(after);
  });

  test("workflowPrefix and workflowNames name the files and the workflows", () => {
    const { files } = renderFull({
      workflowPrefix: "app-",
      workflowNames: "deploy:release",
    });
    expect(files.has(`${WORKFLOWS}/app-ci.yml`)).toBe(true);
    expect(files.has(`${WORKFLOWS}/release.yml`)).toBe(true);
    expect(file(files, "release")).toContain(
      "uses: ./.github/workflows/app-ci.yml",
    );
  });

  test("actionlint=false drops its job, migrate=false the deploy migration", () => {
    const { files } = renderFull({ actionlint: false, migrate: false });
    expect(Object.keys(jobs(file(files, "ci")))).toEqual(["checks"]);
    expect(file(files, "deploy")).not.toContain("db:migrate");
  });

  test("deployOnPush picks the environments a push releases; none leaves only dispatch", () => {
    const both = file(renderFull({ deployOnPush: "dev,prd" }).files, "deploy");
    expect(jobs(both)["deploy-prd"]?.if).toContain(
      "github.event_name == 'push'",
    );
    const none = renderFull({ deployOnPush: "none" }).files;
    expect(parse(file(none, "deploy")).on).not.toHaveProperty("push");
    expect(parse(file(none, "ci")).on).toHaveProperty("push");
    expect(() => renderFull({ deployOnPush: "stg" })).toThrow(
      "deployOnPush names stg, which is not one of the environments (dev, prd)",
    );
  });

  test("an empty gate deploys without one", () => {
    const deploy = file(renderFull({ deployGateVariable: "" }).files, "deploy");
    expect(deploy).not.toContain("vars.DEPLOY_");
  });

  test("deployEnvironments outside a Workers module's environments is refused", () => {
    expect(() => renderFull({ deployEnvironments: "stg" })).toThrow(
      "not one of backend-workers.environments",
    );
  });

  test("Workers with no environments deploy the top level from one environment", () => {
    const siblings = fullSiblings({
      "backend-workers": defaults("backend-workers"),
      "cloudflare-workers": undefined,
    });
    const deploy = file(renderFull({}, siblings).files, "deploy");
    expect(Object.keys(jobs(deploy))).toEqual(["ci", "deploy-dev"]);
    expect(deploy).toContain("run: bun run deploy\n");
    expect(() =>
      renderFull({ deployEnvironments: "dev,prd" }, siblings),
    ).toThrow("would all deploy apps/backend's top-level Worker");
  });

  test("by default each environment releases the Workers modules that list it", () => {
    const siblings = fullSiblings({
      "backend-workers": defaults("backend-workers", {
        environments: "stg,prd",
      }),
      "cloudflare-workers": defaults("cloudflare-workers", {
        environments: "stg",
      }),
    });
    const deploy = jobs(file(renderFull({}, siblings).files, "deploy"));
    expect(Object.keys(deploy)).toEqual(["ci", "deploy-stg", "deploy-prd"]);
    const stg = JSON.stringify(deploy["deploy-stg"]);
    const prd = JSON.stringify(deploy["deploy-prd"]);
    expect(stg).toContain("apps/backend");
    expect(stg).toContain("apps/client");
    expect(prd).toContain("apps/backend");
    expect(prd).not.toContain("apps/client");
    expect(() =>
      renderFull({ deployEnvironments: "stg,prd" }, siblings),
    ).toThrow("lists prd, which is not one of cloudflare-workers.environments");
  });

  test("a Workers module with no environments deploys its top level from the first job", () => {
    const siblings = fullSiblings({
      "backend-workers": defaults("backend-workers", {
        environments: "stg,prd",
      }),
      "cloudflare-workers": defaults("cloudflare-workers"),
    });
    const deploy = jobs(file(renderFull({}, siblings).files, "deploy"));
    expect(Object.keys(deploy)).toEqual(["ci", "deploy-stg", "deploy-prd"]);
    expect(JSON.stringify(deploy["deploy-stg"])).toContain("apps/client");
    expect(JSON.stringify(deploy["deploy-prd"])).not.toContain("apps/client");
  });

  test("a Workers module without deploy scripts is left out of deploy, and said so", () => {
    const siblings = fullSiblings({
      "cloudflare-workers": defaults("cloudflare-workers", {
        ...WORKER_ENVIRONMENTS,
        deployScripts: false,
      }),
    });
    const rendered = renderFull({}, siblings);
    expect(file(rendered.files, "deploy")).not.toContain("apps/client");
    expect(rendered.warnings.join("\n")).toContain(
      "cloudflare-workers.deployScripts is false",
    );
  });

  test("reviewers go to the setup script, at most six", () => {
    const setup =
      renderFull({ applyReviewers: "octocat,hubot" }).files.get(SETUP) ?? "";
    expect(setup).toContain(
      "ensure_environment terraform-dev main octocat hubot",
    );
    expect(setup).toContain("ensure_environment dev main\n");
    expect(() => renderFull({ deployReviewers: "a,b,c,d,e,f,g" })).toThrow(
      "at most 6",
    );
  });

  test("setupScript moves the script", () => {
    const { files } = renderFull({ setupScript: "scripts/github-setup" });
    expect(files.has("scripts/github-setup")).toBe(true);
    expect(files.has(SETUP)).toBe(false);
  });
});

describe("the terraform contract", () => {
  test("plan runs every environment with the read-only state keys and no lock", () => {
    const plan = file(renderFull().files, "tf-plan");
    expect(Object.keys(jobs(plan))).toEqual(["fmt", "plan-dev", "plan-prd"]);
    expect(jobs(plan)["plan-dev"]?.env).toEqual({
      TF_ROOT: "infra/terraform/envs/dev",
    });
    expect(plan).toContain(
      `R2_STATE_ACCESS_KEY_ID: \${{ secrets.R2_STATE_RO_ACCESS_KEY_ID }}`,
    );
    expect(plan).toContain("plan -lock=false -detailed-exitcode");
    expect(plan).toContain(
      "DEMO_CLOUDFLARE_API_TOKEN_FILE=$DEMO_KEYS_DIR/.DEMO_CLOUDFLARE_PLAN_API_TOKEN",
    );
  });

  test("apply waits on the environment and uses the read-write keys and the resource tokens", () => {
    const apply = file(renderFull().files, "tf-apply");
    const job = jobs(apply)["apply-prd"];
    expect(job?.environment).toBe("terraform-prd");
    expect(job?.if).toBe(
      "github.ref == 'refs/heads/main' && inputs.environment == 'prd'",
    );
    expect(apply).toContain(
      `R2_STATE_ACCESS_KEY_ID: \${{ secrets.R2_STATE_ACCESS_KEY_ID }}`,
    );
    expect(apply).toContain(
      `CLOUDFLARE_WORKERS_API_TOKEN: \${{ secrets.CLOUDFLARE_WORKERS_API_TOKEN }}`,
    );
  });

  test("every key the workflows write is one the terraform scripts read", async () => {
    await apply([...API, "backend-workers", "terraform", ACTIONS], {
      "backend-workers": WORKER_ENVIRONMENTS,
    });
    const tf = await ctx.read("infra/terraform/bin/tf");
    const writeKeys = await ctx.read("infra/terraform/bin/write-token-keys");
    const plan = await workflow("tf-plan");
    expect(tf).toContain("DEMO_KEYS_DIR");
    expect(tf).toContain("DEMO_CLOUDFLARE_API_TOKEN_FILE");
    for (const key of [
      "R2_STATE_ACCESS_KEY_ID",
      "R2_STATE_SECRET_ACCESS_KEY",
      "NEON_API_KEY",
      "CLOUDFLARE_ACCOUNT_ID",
    ]) {
      expect(plan).toContain(`${key}:`);
      expect(tf).toContain(key);
    }
    expect(writeKeys).toContain("R2_STATE_RO");
    expect(writeKeys).toContain('CLOUDFLARE_$(upper "$job")_API_TOKEN');
    expect(await ctx.exists("infra/terraform/envs/dev/versions.tf")).toBe(true);
    expect(await ctx.exists("infra/terraform/bin/ci-keys")).toBe(true);
  });

  test("the setup script reads the migration URL from each root's output", () => {
    const setup = renderFull().files.get(SETUP) ?? "";
    expect(setup).toContain(
      'set_secret "DATABASE_MIGRATION_URL" "" "dev" "infra/terraform/envs/dev" "owner_database_url" "" ""',
    );
    expect(setup).toContain(`keys_dir="\${DEMO_KEYS_DIR:-$HOME/.keys}"`);
  });
});

describe("wiring to the observed modules", () => {
  const answers = {
    db: { appRole: "app_user" },
    "backend-workers": WORKER_ENVIRONMENTS,
    anbase: { registry: "npm" },
  };
  const WITH: readonly BuiltInModuleId[] = [
    ...API,
    "turborepo",
    "terraform",
    "backend-workers",
  ];

  test("github-actions applied before or after terraform, backend-workers and turborepo renders the same files", async () => {
    await apply([...WITH, ACTIONS], answers);
    const together = await generated();
    expect(Object.keys(together)).toContain(`${WORKFLOWS}/deploy.yml`);
    expect(Object.keys(together)).toContain(`${WORKFLOWS}/tf-apply.yml`);

    await freshProject();
    await apply([...API, ACTIONS], answers);
    const list = modules([...WITH, ACTIONS]);
    await run(ctx, list, {
      answers: withDefaultAnswers(list, answers),
      skipApplied: true,
      resolveModule,
    });
    expect(await generated()).toEqual(together);

    await freshProject();
    await apply(WITH, answers);
    await run(ctx, list, {
      answers: withDefaultAnswers(list, answers),
      skipApplied: true,
      resolveModule,
    });
    expect(await generated()).toEqual(together);
  });

  test("removing terraform and backend-workers takes their workflows away", async () => {
    await apply([...WITH, ACTIONS], answers);
    for (const id of ["backend-workers", "terraform"] as const) {
      const [module] = modulesByIds([id]);
      if (!module) throw new Error("module missing");
      await revert(ctx, module, { resolveModule });
    }
    expect(Object.keys(await generated())).toEqual([
      SETUP,
      `${WORKFLOWS}/ci.yml`,
    ]);
  });

  test("a workflow the project edited is kept, and the change reported", async () => {
    await apply([...API, ACTIONS]);
    const edited = `${await workflow("ci")}# ours\n`;
    await ctx.write(`${WORKFLOWS}/ci.yml`, edited, { overwrite: true });
    const list = modules([...API, "turborepo"]);
    await run(ctx, list, {
      answers: withDefaultAnswers(list, {}),
      skipApplied: true,
      resolveModule,
    });
    expect(await workflow("ci")).toBe(edited);
    expect(warnings.join("\n")).toContain(
      ".github/workflows/ci.yml has local changes",
    );
  });

  test("remove deletes the unedited files and keeps edited ones", async () => {
    await apply([...API, ACTIONS]);
    await ctx.write(SETUP, "# ours\n", { overwrite: true });
    const [module] = modulesByIds([ACTIONS]);
    if (!module) throw new Error("module missing");
    await revert(ctx, module, { resolveModule });
    expect(Object.keys(await generated())).toEqual([SETUP]);
  });
});

describe("recorded terraform answers are checked before they reach a script", () => {
  const hostile: [Answers, string][] = [
    [
      { environments: "dev,x$(id>&2)" },
      "recorded answer terraform.environments takes",
    ],
    [{ keysDir: "/tmp/$(id)" }, "recorded answer terraform.keysDir takes"],
    [{ dir: "../outside" }, "recorded answer terraform.dir takes"],
    [{ keysPrefix: "app_$(id)" }, "recorded answer terraform.keysPrefix takes"],
    [
      { stateBackend: "gcs" },
      "recorded answer terraform.stateBackend takes one of",
    ],
    [{ edge: "fastly" }, "recorded answer terraform.edge takes one of"],
    [{ database: "rds" }, "recorded answer terraform.database takes one of"],
    [{ tokens: "plan:$(id)" }, "recorded answer terraform.tokens takes"],
    [
      { providerSources: "neon:$(id)/x/y" },
      "recorded answer terraform.providerSources takes",
    ],
  ];

  test.each(hostile)("%p is refused", (terraform, message) => {
    const siblings = fullSiblings({
      terraform: defaults("terraform", terraform),
    });
    expect(() => renderFull({}, siblings)).toThrow(message);
  });

  test("an unrecorded value asks for an upgrade", () => {
    const { tokens: _tokens, ...rest } = defaults("terraform");
    expect(() => renderFull({}, fullSiblings({ terraform: rest }))).toThrow(
      "terraform.tokens is not recorded",
    );
  });
});

describe("per-environment and per-job answers", () => {
  test("reviewers: a bare login for every environment, <env>:<login> for one", () => {
    const setup =
      renderFull({ deployReviewers: "octocat,prd:hubot" }).files.get(SETUP) ??
      "";
    expect(setup).toContain("ensure_environment dev main octocat\n");
    expect(setup).toContain("ensure_environment prd main octocat hubot\n");
    expect(() => renderFull({ applyReviewers: "stg:hubot" })).toThrow(
      "applyReviewers names stg",
    );
  });

  test("environment names: <env>:<name> overrides the template", () => {
    const deploy = file(
      renderFull({ deployEnvironment: "cf-{env},prd:production" }).files,
      "deploy",
    );
    expect(jobs(deploy)["deploy-dev"]?.environment).toBe("cf-dev");
    expect(jobs(deploy)["deploy-prd"]?.environment).toBe("production");
    const apply = file(
      renderFull({ applyEnvironment: "terraform-{env},dev:sandbox" }).files,
      "tf-apply",
    );
    expect(jobs(apply)["apply-dev"]?.environment).toBe("sandbox");
    expect(() => renderFull({ deployEnvironment: "prd:production" })).toThrow(
      "needs one bare name",
    );
  });

  test("gates: <env>:none drops one, <env>:<NAME> renames one", () => {
    const deploy = file(
      renderFull({
        deployGateVariable: "DEPLOY_{ENV}_ENABLED,dev:none,prd:SHIP_PRD",
      }).files,
      "deploy",
    );
    expect(jobs(deploy)["deploy-dev"]?.if).not.toContain("vars.");
    expect(jobs(deploy)["deploy-prd"]?.if).toContain("vars.SHIP_PRD == 'true'");
  });

  test("jobRunners and jobTimeouts take a job or deploy.<env>", () => {
    const { files } = renderFull({
      jobRunners: "apply:self-hosted,deploy.prd:ubuntu-24.04-arm",
      jobTimeouts: "deploy:30,deploy.prd:45",
    });
    const deploy = jobs(file(files, "deploy"));
    expect(deploy["deploy-dev"]?.["runs-on"]).toBe("ubuntu-24.04");
    expect(deploy["deploy-dev"]?.["timeout-minutes"]).toBe(30);
    expect(deploy["deploy-prd"]?.["runs-on"]).toBe("ubuntu-24.04-arm");
    expect(deploy["deploy-prd"]?.["timeout-minutes"]).toBe(45);
    expect(jobs(file(files, "tf-apply"))["apply-dev"]?.["runs-on"]).toBe(
      "self-hosted",
    );
    expect(() => renderFull({ jobTimeouts: "deploy.stg:10" })).toThrow(
      "jobTimeouts names stg",
    );
  });

  test("deploy variables and secrets scope to an environment, an app, or both", () => {
    const deploy = file(
      renderFull({
        deployVariables: "client:NEXT_PUBLIC_API_URL,prd:SENTRY_ENV",
        deploySecrets: "prd.backend:SENTRY_TOKEN",
      }).files,
      "deploy",
    );
    const steps = (id: string) => {
      const list = jobs(deploy)[id]?.steps;
      return Array.isArray(list) ? list.filter(isRecord) : [];
    };
    const env = (id: string, name: string) =>
      steps(id).find((step) => step.name === name)?.env;
    expect(env("deploy-dev", "Deploy apps/backend")).not.toHaveProperty(
      "NEXT_PUBLIC_API_URL",
    );
    expect(env("deploy-dev", "Deploy apps/client")).toHaveProperty(
      "NEXT_PUBLIC_API_URL",
    );
    expect(env("deploy-prd", "Deploy apps/backend")).toHaveProperty(
      "SENTRY_TOKEN",
    );
    expect(env("deploy-prd", "Deploy apps/client")).not.toHaveProperty(
      "SENTRY_TOKEN",
    );
    expect(env("deploy-prd", "Deploy apps/client")).toHaveProperty(
      "SENTRY_ENV",
    );
    expect(env("deploy-dev", "Deploy apps/client")).not.toHaveProperty(
      "SENTRY_ENV",
    );
  });

  test("deployBranch and applyBranch move the push trigger, the job check and the rules", () => {
    const { files } = renderFull({
      branches: "main,release",
      deployBranch: "release",
      applyBranch: "main",
    });
    const deploy = file(files, "deploy");
    expect(parse(deploy).on).toMatchObject({ push: { branches: ["release"] } });
    expect(jobs(deploy)["deploy-dev"]?.if).toContain("refs/heads/release");
    expect(parse(file(files, "ci")).on).toMatchObject({
      push: { branches: ["main"] },
    });
    expect(files.get(SETUP)).toContain("ensure_environment dev release");
    expect(files.get(SETUP)).toContain("ensure_environment terraform-dev main");
  });

  test("variableNames renames a variable the workflows read", () => {
    const plan = file(
      renderFull(
        { variableNames: "AWS_REGION:STATE_REGION" },
        fullSiblings({
          terraform: defaults("terraform", { stateBackend: "s3" }),
        }),
      ).files,
      "tf-plan",
    );
    expect(plan).toContain(`AWS_REGION: \${{ vars.STATE_REGION }}`);
  });

  test("every deploy job checks the deploy branch, since a missing environment has no rules", () => {
    const deploy = file(renderFull({ deployGateVariable: "" }).files, "deploy");
    for (const [id, job] of Object.entries(jobs(deploy))) {
      if (id === "ci") continue;
      expect(job.if).toContain("github.ref == 'refs/heads/main'");
    }
  });
});

describe("other review items", () => {
  test("actionlint picks its archive and checksum from the runner's architecture", () => {
    const ci = file(renderFull().files, "ci");
    expect(ci).toContain('case "$RUNNER_ARCH" in');
    expect(ci).toContain("X64) arch=amd64 sha256=");
    expect(ci).toContain("ARM64) arch=arm64 sha256=");
    expect(ci).toContain("actionlint has no pinned build for $RUNNER_ARCH");
  });

  test("the Postgres image follows terraform.postgresVersion unless set", () => {
    const at16 = fullSiblings({
      terraform: defaults("terraform", { postgresVersion: "16,prd:17" }),
    });
    expect(file(renderFull({}, at16).files, "ci")).toContain(
      "image: postgres:16-alpine",
    );
    expect(
      file(renderFull({ postgresImage: "postgres:18" }, at16).files, "ci"),
    ).toContain("image: postgres:18");
    const noTerraform = fullSiblings({ terraform: undefined });
    expect(file(renderFull({}, noTerraform).files, "ci")).toContain(
      "image: postgres:17-alpine",
    );
  });

  test("a setup script among the workflows is refused", () => {
    expect(() =>
      renderFull({ setupScript: ".github/workflows/setup" }),
    ).toThrow("would sit among the workflows");
  });

  test("checks naming a script no module adds is refused", () => {
    const withoutTurbo = fullSiblings({ turborepo: undefined });
    expect(() => renderFull({ checks: "lint,test" }, withoutTurbo)).toThrow(
      "checks lists test, which no applied module adds",
    );
  });

  test("the setup script warns on a shared Neon key", () => {
    const setup = renderFull().files.get(SETUP) ?? "";
    expect(setup).toContain("same_value NEON_PLAN_API_KEY");
    expect(setup).toContain('command -v "$command"');
    expect(setup).toContain("tr -c 'A-Z0-9_' '_'");
    expect(setup).toContain("wait_timer: $wait.wait_timer");
  });

  test("provider is recorded and picks the adapter", () => {
    expect(defaults(ACTIONS).provider).toBe("github");
    expect(() => renderFull({ provider: "gitlab" })).toThrow(
      "provider must be one of github",
    );
  });
});

describe("a workflow the project already had", () => {
  test("survives add, and add reports it", async () => {
    const ours = "name: ours\n";
    await ctx.write(`${WORKFLOWS}/ci.yml`, ours);
    await apply([...API, ACTIONS]);
    expect(await workflow("ci")).toBe(ours);
    expect(warnings.join("\n")).toContain(
      ".github/workflows/ci.yml has local changes",
    );
  });
});

describe("the terraform contract, re-seeded", () => {
  function withTerraform(answers: Answers, extra: SiblingAnswers = {}) {
    return fullSiblings({
      terraform: defaults("terraform", answers),
      ...extra,
    });
  }

  test("envsDir moves every root path the workflows and setup-ci use", () => {
    const { files } = renderFull({}, withTerraform({ envsDir: "roots" }));
    expect(jobs(file(files, "tf-plan"))["plan-dev"]?.env).toEqual({
      TF_ROOT: "infra/terraform/roots/dev",
    });
    expect(jobs(file(files, "tf-apply"))["apply-prd"]?.env).toEqual({
      TF_ROOT: "infra/terraform/roots/prd",
    });
    expect(files.get(SETUP)).toContain(
      '"infra/terraform/roots/dev" "owner_database_url"',
    );
  });

  test("terraformBinary=tofu installs OpenTofu, pinned, and formats with tofu", () => {
    const { files } = renderFull(
      {},
      withTerraform({ terraformBinary: "tofu" }),
    );
    const plan = file(files, "tf-plan");
    const pin = ACTION_PINS.setupOpentofu;
    expect(plan).toContain(
      `uses: ${pin.repository}@${pin.sha} # ${pin.version}`,
    );
    expect(plan).toContain(
      `tofu_version: "${GITHUB_ACTIONS_DEFAULTS.tofuVersion}"`,
    );
    expect(plan).toContain("tofu_wrapper: false");
    expect(plan).toContain(
      "run: tofu fmt -check -recursive -diff infra/terraform",
    );
    expect(plan).not.toContain("setup-terraform");
  });

  test("a terraformBinary path skips the Terraform workflows, and says why", () => {
    const rendered = renderFull(
      {},
      withTerraform({ terraformBinary: "/opt/bin/terraform" }),
    );
    expect(rendered.files.has(`${WORKFLOWS}/tf-plan.yml`)).toBe(false);
    expect(rendered.warnings.join("\n")).toContain(
      "which a runner does not have",
    );
  });

  test("per-environment deploy and plan tokens come from terraform.tokens", () => {
    const siblings = withTerraform({
      tokens: "workers,hyperdrive,r2,plan:dev,plan:prd,deploy:dev,deploy:prd",
    });
    const { files } = renderFull({}, siblings);
    const deploy = file(files, "deploy");
    expect(deploy).toContain(
      `CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_DEPLOY_DEV_API_TOKEN }}`,
    );
    expect(deploy).toContain(
      `CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_DEPLOY_PRD_API_TOKEN }}`,
    );
    const plan = file(files, "tf-plan");
    expect(plan).toContain(
      `CLOUDFLARE_PLAN_PRD_API_TOKEN: \${{ secrets.CLOUDFLARE_PLAN_PRD_API_TOKEN }}`,
    );
    expect(plan).toContain(".DEMO_CLOUDFLARE_PLAN_DEV_API_TOKEN");
    const setup = files.get(SETUP) ?? "";
    expect(setup).toContain(
      'set_secret "CLOUDFLARE_DEPLOY_PRD_API_TOKEN" "CLOUDFLARE_DEPLOY_PRD_API_TOKEN" "prd"',
    );
  });

  test("tokens without plan or deploy: no plan token is required, and deploy says what to set", () => {
    const rendered = renderFull(
      {},
      withTerraform({ tokens: "workers,hyperdrive,r2" }),
    );
    expect(file(rendered.files, "tf-plan")).not.toContain("CLOUDFLARE_PLAN");
    expect(rendered.warnings.join("\n")).toContain(
      "terraform issues no deploy token for dev",
    );
  });

  test("a state region in the backend drops AWS_REGION; without one the job reads it", () => {
    const s3 = { stateBackend: "s3", stateBucket: "demo-state" };
    const withRegion = file(
      renderFull({}, withTerraform({ ...s3, region: "state:eu-central-1" }))
        .files,
      "tf-plan",
    );
    expect(withRegion).not.toContain("AWS_REGION");
    const without = file(renderFull({}, withTerraform(s3)).files, "tf-plan");
    expect(without).toContain(`AWS_REGION: \${{ vars.AWS_REGION }}`);
  });

  test("a provider source on another registry host gets its TF_TOKEN credential", () => {
    const siblings = withTerraform({
      providerSources: "neon:registry.example.com/acme/neon",
    });
    const plan = file(renderFull({}, siblings).files, "tf-plan");
    expect(plan).toContain(
      `TF_TOKEN_registry_example_com: \${{ secrets.TF_TOKEN_REGISTRY_EXAMPLE_COM }}`,
    );
    const renamed = file(
      renderFull(
        { registryTokenSecrets: "registry.example.com:ACME_REGISTRY" },
        siblings,
      ).files,
      "tf-apply",
    );
    expect(renamed).toContain(
      `TF_TOKEN_registry_example_com: \${{ secrets.ACME_REGISTRY }}`,
    );
    expect(() =>
      renderFull({ registryTokenSecrets: "other.example.com:X" }, siblings),
    ).toThrow("registryTokenSecrets names other.example.com");
    const onDefault = withTerraform({
      providerSources: "neon:registry.terraform.io/kislerdm/neon",
    });
    expect(file(renderFull({}, onDefault).files, "tf-plan")).not.toContain(
      "TF_TOKEN_",
    );
  });

  test("the CLI version must meet terraform.terraformVersion", () => {
    expect(() =>
      renderFull({ terraformVersion: "1.10.0" }, withTerraform({})),
    ).toThrow(
      "terraformVersion is 1.10.0, which terraform.terraformVersion (>= 1.11) does not allow",
    );
    expect(() =>
      renderFull(
        { tofuVersion: "1.9.0" },
        withTerraform({ terraformBinary: "tofu", terraformVersion: "~> 1.12" }),
      ),
    ).toThrow("tofuVersion is 1.9.0");
    expect(() =>
      renderFull({}, withTerraform({ terraformVersion: "~> 1.14.0" })),
    ).toThrow("terraformVersion is");
  });

  test("keysPrefix and the key variables come from terraform", () => {
    const plan = file(
      renderFull({}, withTerraform({ keysPrefix: "ACME_" })).files,
      "tf-plan",
    );
    expect(plan).toContain('ACME_KEYS_DIR="$RUNNER_TEMP/keys"');
    expect(plan).toContain("ACME_CLOUDFLARE_API_TOKEN_FILE=");
    expect(plan).toContain("bash infra/terraform/bin/ci-keys");
  });
});

describe("final review items", () => {
  test("a source on either public registry needs no token, whichever CLI runs it", () => {
    const siblings = fullSiblings({
      terraform: defaults("terraform", {
        terraformBinary: "tofu",
        providerSources: "neon:registry.terraform.io/kislerdm/neon",
      }),
    });
    expect(file(renderFull({}, siblings).files, "tf-plan")).not.toContain(
      "TF_TOKEN_",
    );
  });

  test("an environment named . or .. is refused", () => {
    expect(() => renderFull({ deployEnvironment: "{env},prd:.." })).toThrow(
      "deployEnvironment must be",
    );
  });

  test("team:<slug> reviewers reach setup-ci; a bad slug is refused", () => {
    const setup =
      renderFull({ applyReviewers: "octocat,prd:team:platform" }).files.get(
        SETUP,
      ) ?? "";
    expect(setup).toContain(
      "ensure_environment terraform-prd main octocat team:platform",
    );
    expect(setup).toContain(`gh api "orgs/\${repo%%/*}/teams/\${1#team:}"`);
    expect(() => renderFull({ applyReviewers: "team:Platform" })).toThrow(
      "is not a GitHub login or team:<slug>",
    );
  });

  test("secretNames and variableNames take <env>: overrides; setup-ci sets the variable in that environment", () => {
    const { files } = renderFull({
      secretNames: "prd:NEON_PLAN_API_KEY:NEON_PLAN_PRD",
      variableNames: "prd:CLOUDFLARE_ACCOUNT_ID:CF_ACCOUNT_PRD",
    });
    const plan = jobs(file(files, "tf-plan"));
    expect(JSON.stringify(plan["plan-prd"])).toContain("secrets.NEON_PLAN_PRD");
    expect(JSON.stringify(plan["plan-dev"])).toContain(
      "secrets.NEON_PLAN_API_KEY",
    );
    const deploy = jobs(file(files, "deploy"));
    expect(JSON.stringify(deploy["deploy-prd"])).toContain(
      "vars.CF_ACCOUNT_PRD",
    );
    expect(JSON.stringify(deploy["deploy-dev"])).toContain(
      "vars.CLOUDFLARE_ACCOUNT_ID",
    );
    expect(files.get(SETUP)).toContain(
      'set_variable "CF_ACCOUNT_PRD" "CLOUDFLARE_ACCOUNT_ID" "prd"',
    );
  });

  test("migrate takes <env>:false, and a recorded boolean still reads", () => {
    const deploy = jobs(
      file(renderFull({ migrate: "true,prd:false" }).files, "deploy"),
    );
    expect(JSON.stringify(deploy["deploy-dev"])).toContain("db:migrate");
    expect(JSON.stringify(deploy["deploy-prd"])).not.toContain("db:migrate");
    const legacy = jobs(file(renderFull({ migrate: false }).files, "deploy"));
    expect(JSON.stringify(legacy["deploy-dev"])).not.toContain("db:migrate");
  });
});
