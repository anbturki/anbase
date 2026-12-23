import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Answers } from "@anbase/scaffold";
import { defaultAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { CI_TEST_VALUE_SOURCES } from "../src/modules/github-actions/ci-env";
import { DEFAULT_SETUP_SCRIPT } from "../src/modules/github-actions/providers/github/validate";
import { renderCi } from "../src/modules/github-actions/render";
import {
  isObserved,
  type SiblingAnswers,
} from "../src/modules/github-actions/siblings";

function defaults(id: BuiltInModuleId, extra: Answers = {}): Answers {
  const [module] = modulesByIds([id]);
  if (!module) throw new Error(`no module ${id}`);
  return { ...defaultAnswers(module), ...extra };
}

const WORKERS = { environments: "dev,prd" };

function siblings(extra: SiblingAnswers = {}): SiblingAnswers {
  return {
    anbase: defaults("anbase", { registry: "npm" }),
    biome: {},
    turborepo: defaults("turborepo"),
    db: defaults("db", { appRole: "app_user" }),
    terraform: defaults("terraform"),
    storage: defaults("storage"),
    "backend-workers": defaults("backend-workers", WORKERS),
    "cloudflare-workers": defaults("cloudflare-workers", WORKERS),
    ...extra,
  };
}

function render(answers: Answers, extra: SiblingAnswers = {}) {
  return renderCi("demo", defaults("github-actions", answers), siblings(extra));
}

type Parsed = Record<string, unknown>;

function isRecord(value: unknown): value is Parsed {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown): Parsed {
  if (!isRecord(value)) throw new Error("not a mapping");
  return value;
}

function workflow(files: ReadonlyMap<string, string>, name: string): Parsed {
  return record(
    Bun.YAML.parse(files.get(`.github/workflows/${name}.yml`) ?? ""),
  );
}

function job(parsed: Parsed, id: string): Parsed {
  return record(record(parsed.jobs)[id]);
}

function steps(parsed: Parsed, id: string): Parsed[] {
  const found = job(parsed, id).steps;
  return Array.isArray(found) ? found.map(record) : [];
}

function named(list: readonly Parsed[], name: string): Parsed {
  const found = list.find((step) => step.name === name);
  if (found === undefined) throw new Error(`no step ${name}`);
  return found;
}

describe("ci's test environment", () => {
  test("ciEnv values and audit's test key reach the checks job", () => {
    const { files } = render(
      { ciEnv: "PAGE_CURSOR_KEY:abc=,HOST_MINI_APPS:fixture" },
      { audit: {} },
    );
    const env = record(job(workflow(files, "ci"), "checks").env);
    expect(env.PAGE_CURSOR_KEY).toBe("abc=");
    expect(env.HOST_MINI_APPS).toBe("fixture");
    const key = String(env.AUDIT_CURSOR_KEY);
    expect(atob(key)).toHaveLength(32);
    expect(env.DATABASE_MIGRATION_URL).toContain("postgres://");
  });

  test("a variable turborepo passes to test with no ci value is reported", () => {
    const { warnings } = render(
      { ciEnv: "PAGE_CURSOR_KEY:x" },
      {
        turborepo: defaults("turborepo", {
          env: "test:PAGE_CURSOR_KEY,test:HOST_MINI_APPS,lint:OTHER",
          globalPassThroughEnv: "CI,VERCEL_*",
        }),
      },
    );
    expect(warnings).toEqual([
      "github-actions: ciEnv gives HOST_MINI_APPS no value, which turborepo passes to test or build; ci runs them with it unset. Give it a test value with --answer github-actions.ciEnv=HOST_MINI_APPS:<value>.",
    ]);
  });

  test("task names are read as turborepo reads them: the name after the last colon", () => {
    const { warnings } = render(
      {},
      {
        turborepo: defaults("turborepo", {
          env: "test:e2e:E2E_ONLY,build:BUILD_KEY",
        }),
      },
    );
    expect(warnings).toEqual([
      "github-actions: ciEnv gives BUILD_KEY no value, which turborepo passes to test or build; ci runs them with it unset. Give it a test value with --answer github-actions.ciEnv=BUILD_KEY:<value>.",
    ]);
  });

  test("every module with ci test values is observed, and ciEnv wins over them", () => {
    for (const source of CI_TEST_VALUE_SOURCES) {
      expect(isObserved(source.moduleId)).toBe(true);
    }
    const { files } = render({ ciEnv: "AUDIT_CURSOR_KEY:mine" }, { audit: {} });
    expect(
      record(job(workflow(files, "ci"), "checks").env).AUDIT_CURSOR_KEY,
    ).toBe("mine");
  });

  test("ciEnv cannot replace the database connection ci sets", () => {
    expect(() => render({ ciEnv: "DATABASE_URL:postgres://x" })).toThrow(
      "github-actions: ciEnv sets DATABASE_URL, which ci sets itself",
    );
  });
});

const RUNTIME: Answers = {
  deployWorkerVars: [
    "backend:WEB_APP_URL=output:app_origin",
    "EMAIL_PROVIDER=value:cloudflare",
    "prd.backend:SHARED=var:SHARED_ORIGIN",
    "client:BRAND",
  ].join(","),
  deployWorkerSecrets:
    "backend:BETTER_AUTH_SECRET,dev.backend:EMAIL_TOKEN=key:CLOUDFLARE_EMAIL_SEND_DEV_API_TOKEN",
};

describe("Worker variables and secrets set at deploy", () => {
  const { files } = render(RUNTIME);
  const deploy = workflow(files, "deploy");

  test("the backend deploy passes each variable with --var and the secrets in a file", () => {
    const backend = named(steps(deploy, "deploy-dev"), "Deploy apps/backend");
    expect(record(backend.env)).toMatchObject({
      WORKER_VAR_WEB_APP_URL: `\${{ vars.WEB_APP_URL }}`,
      WORKER_VAR_EMAIL_PROVIDER: "cloudflare",
      WORKER_SECRET_BETTER_AUTH_SECRET: `\${{ secrets.BETTER_AUTH_SECRET }}`,
      WORKER_SECRET_EMAIL_TOKEN: `\${{ secrets.EMAIL_TOKEN }}`,
    });
    const run = String(backend.run);
    expect(run).toContain(
      'bun run deploy:dev --secrets-file "$secrets_file" --var "WEB_APP_URL:$WORKER_VAR_WEB_APP_URL" --var "EMAIL_PROVIDER:$WORKER_VAR_EMAIL_PROVIDER"',
    );
    expect(run).toContain(
      "jq -n '{BETTER_AUTH_SECRET: env.WORKER_SECRET_BETTER_AUTH_SECRET, EMAIL_TOKEN: env.WORKER_SECRET_EMAIL_TOKEN}'",
    );
    const prd = named(steps(deploy, "deploy-prd"), "Deploy apps/backend");
    expect(record(prd.env).WORKER_VAR_SHARED).toBe(
      `\${{ vars.SHARED_ORIGIN }}`,
    );
    expect(String(prd.run)).not.toContain("EMAIL_TOKEN");
  });

  test("the client deploy quotes each value for the shell OpenNext runs wrangler in", () => {
    const client = named(steps(deploy, "deploy-dev"), "Deploy apps/client");
    expect(String(client.run)).toContain(
      '--var "$(sh_quote "BRAND:$WORKER_VAR_BRAND")"',
    );
    expect(String(client.run)).not.toContain("WEB_APP_URL");
  });

  test("setup-ci reads each value where its source says", () => {
    const setup = files.get(DEFAULT_SETUP_SCRIPT) ?? "";
    expect(setup).toContain(
      'set_variable "WEB_APP_URL" "" "dev" "infra/terraform/envs/dev" "app_origin" "" ""',
    );
    expect(setup).toContain(
      'set_secret "EMAIL_TOKEN" "CLOUDFLARE_EMAIL_SEND_DEV_API_TOKEN" "dev" "" "" "" ""',
    );
    expect(setup).toContain('set_variable "SHARED_ORIGIN" "" "prd"');
    expect(setup).not.toContain('"EMAIL_PROVIDER"');
  });

  test("an environment the deploy does not have is refused", () => {
    expect(() => render({ deployWorkerVars: "stg:X" })).toThrow(
      "github-actions: deployWorkerVars names stg, which is not one of the environments",
    );
  });

  test("an output source needs a Terraform root for that environment", () => {
    expect(() =>
      render(
        { deployWorkerVars: "X=output:o", deployEnvironments: "stg" },
        {
          "backend-workers": defaults("backend-workers", {
            environments: "stg",
          }),
          "cloudflare-workers": defaults("cloudflare-workers", {
            environments: "stg",
          }),
        },
      ),
    ).toThrow("but stg has no Terraform root to read it from");
  });
});

describe("the deploy command, run", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-worker-runtime-"));
    mkdirSync(join(dir, "bin"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  // A stand-in for bun run: the client's OpenNext joins wrangler's arguments
  // into one shell command line, which this reproduces with sh -c.
  function fakeBun(joinThroughShell: boolean): void {
    const body = joinThroughShell
      ? "shift 2\nsh -c \"printf '<%s>\\\\n' $*\"\n"
      : "shift 2\nprintf '<%s>\\n' \"$@\"\n";
    writeFileSync(join(dir, "bin/bun"), `#!/usr/bin/env bash\n${body}`);
    chmodSync(join(dir, "bin/bun"), 0o755);
  }

  const tricky = "a b'c$(echo pwned);d";

  function run(step: Parsed, env: Record<string, string>) {
    return Bun.spawnSync(["bash", "-eo", "pipefail", "-c", String(step.run)], {
      cwd: dir,
      env: {
        PATH: `${dir}/bin:${process.env.PATH ?? ""}`,
        RUNNER_TEMP: dir,
        ...env,
      },
    });
  }

  test.skipIf(Bun.which("jq") === null)(
    "the backend gets each value as one argument and its secrets as JSON",
    () => {
      fakeBun(false);
      const deploy = workflow(
        render({
          deployWorkerVars: "backend:TRICKY",
          deployWorkerSecrets: "backend:SECRET",
        }).files,
        "deploy",
      );
      const step = named(steps(deploy, "deploy-dev"), "Deploy apps/backend");
      const script = String(step.run).replace(
        "trap 'rm -f \"$secrets_file\"' EXIT",
        'trap \'cp "$secrets_file" "$RUNNER_TEMP/kept.json"\' EXIT',
      );
      const result = run(
        { run: script },
        { WORKER_VAR_TRICKY: tricky, WORKER_SECRET_SECRET: 's"1' },
      );
      expect(result.stderr.toString()).toBe("");
      expect(result.stdout.toString()).toBe(
        `<--secrets-file>\n<${dir}/worker-secrets-backend.json>\n<--var>\n<TRICKY:${tricky}>\n`,
      );
      expect(JSON.parse(readFileSync(join(dir, "kept.json"), "utf8"))).toEqual({
        SECRET: 's"1',
      });
    },
  );

  test.skipIf(Bun.which("jq") === null)(
    "the client's value, trailing newlines included, and secrets file survive the shell OpenNext passes them through",
    () => {
      fakeBun(true);
      const deploy = workflow(
        render({
          deployWorkerVars: "client:TRICKY",
          deployWorkerSecrets: "client:SECRET",
        }).files,
        "deploy",
      );
      const step = named(steps(deploy, "deploy-dev"), "Deploy apps/client");
      const value = `${tricky}\n\n`;
      const runnerTemp = join(dir, "runner temp");
      mkdirSync(runnerTemp);
      const result = run(step, {
        WORKER_VAR_TRICKY: value,
        WORKER_SECRET_SECRET: "s",
        RUNNER_TEMP: runnerTemp,
      });
      expect(result.stdout.toString()).toBe(
        `<--secrets-file>\n<${runnerTemp}/worker-secrets-client.json>\n<--var>\n<TRICKY:${value}>\n`,
      );
    },
  );

  test("an empty variable or secret fails the deploy, naming it", () => {
    fakeBun(false);
    const deploy = workflow(
      render({ deployWorkerVars: "backend:WEB" }).files,
      "deploy",
    );
    const step = named(steps(deploy, "deploy-dev"), "Deploy apps/backend");
    const result = run(step, { WORKER_VAR_WEB: "" });
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toContain(
      "::error::the Worker variable WEB is empty in this environment",
    );
  });
});

describe("roots the project keeps by hand, and the project's tokens", () => {
  const { files } = render(
    {},
    {
      terraform: defaults("terraform", {
        extraRoots: "dns:hand/dns",
        extraTokens: "dns,email_send:dev",
        tokenPolicies:
          "dns:zone:example.com:DNS Write,email_send:account:Email Sending Write",
      }),
    },
  );

  test("tf-plan and tf-apply get a job for the hand-kept root", () => {
    expect(job(workflow(files, "tf-plan"), "plan-dns").env).toEqual({
      TF_ROOT: "infra/terraform/hand/dns",
    });
    const apply = workflow(files, "tf-apply");
    expect(job(apply, "apply-dns").environment).toBe("terraform-dns");
    const inputs = record(record(record(apply.on).workflow_dispatch).inputs);
    expect(record(inputs.environment).options).toEqual(["dev", "prd", "dns"]);
  });

  test("each apply job can hand a root the project's tokens, its own first", () => {
    const dev = JSON.stringify(steps(workflow(files, "tf-apply"), "apply-dev"));
    expect(dev).toContain("CLOUDFLARE_DNS_API_TOKEN");
    expect(dev).toContain("CLOUDFLARE_EMAIL_SEND_DEV_API_TOKEN");
    const prd = JSON.stringify(steps(workflow(files, "tf-apply"), "apply-prd"));
    expect(prd).not.toContain("EMAIL_SEND");
    expect(files.get(DEFAULT_SETUP_SCRIPT)).toContain(
      'set_secret "CLOUDFLARE_DNS_API_TOKEN" "CLOUDFLARE_DNS_API_TOKEN" "terraform-dns" "" "" "" "optional"',
    );
  });
});

describe("the drift check and plan paths", () => {
  test("off by default: no step, no manifest path", () => {
    const plan = workflow(render({}).files, "tf-plan");
    expect(JSON.stringify(plan)).not.toContain("manifest.json");
  });

  test("driftCheck adds a step per root and watches the manifest; planPaths add filters", () => {
    const plan = workflow(
      render({ driftCheck: true, planPaths: "apps/*/wrangler.jsonc,bun.lock" })
        .files,
      "tf-plan",
    );
    const paths = record(record(plan.on).pull_request).paths;
    expect(paths).toEqual([
      "infra/terraform/**",
      ".github/workflows/tf-plan.yml",
      ".github/workflows/tf-apply.yml",
      ".anbase/manifest.json",
      "apps/*/wrangler.jsonc",
      "bun.lock",
    ]);
    const check = named(
      steps(plan, "plan-dev"),
      "Check the recorded answers match this root",
    );
    expect(String(check.run)).toContain(
      'check "db" "hyperdriveIds" "hyperdrive_id" "dev:"',
    );
    expect(String(check.run)).toContain(
      'check "storage" "r2Buckets" "r2_bucket" "dev:"',
    );
  });

  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-drift-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test.skipIf(Bun.which("jq") === null)(
    "the step passes on recorded values, fails on a stale one, and notes an output not in state",
    () => {
      const plan = workflow(render({ driftCheck: true }).files, "tf-plan");
      const check = named(
        steps(plan, "plan-dev"),
        "Check the recorded answers match this root",
      );
      mkdirSync(join(dir, "infra/terraform/bin"), { recursive: true });
      mkdirSync(join(dir, ".anbase"));
      const outputs = (values: Record<string, string>) =>
        writeFileSync(
          join(dir, "infra/terraform/bin/tf"),
          `case "$4" in\n${Object.entries(values)
            .map(([name, value]) => `  ${name}) printf '%s' '${value}' ;;`)
            .join("\n")}\n  *) exit 1 ;;\nesac\n`,
        );
      const manifest = (ids: string, buckets: string) =>
        writeFileSync(
          join(dir, ".anbase/manifest.json"),
          JSON.stringify({
            modules: {
              db: { answers: { hyperdriveIds: ids } },
              storage: { answers: { r2Buckets: buckets } },
            },
          }),
        );
      const run = () =>
        Bun.spawnSync(["bash", "-eo", "pipefail", "-c", String(check.run)], {
          cwd: dir,
          env: {
            PATH: process.env.PATH ?? "",
            TF_ROOT: "infra/terraform/envs/dev",
          },
        });
      outputs({ hyperdrive_id: "h1", r2_bucket: "b1" });
      manifest("dev:h1,prd:h2", "dev:b1,prd:b2");
      expect(run().exitCode).toBe(0);
      manifest("dev:old,prd:h2", "dev:b1,prd:b2");
      const stale = run();
      expect(stale.exitCode).toBe(1);
      expect(stale.stdout.toString()).toContain(
        "::error file=.anbase/manifest.json::db.hyperdriveIds does not record dev:h1",
      );
      outputs({});
      const fresh = run();
      expect(fresh.exitCode).toBe(0);
      expect(fresh.stdout.toString()).toContain(
        "has no hyperdrive_id in its state yet",
      );
    },
  );
});
