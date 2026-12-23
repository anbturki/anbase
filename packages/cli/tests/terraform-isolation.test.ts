import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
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
import {
  type Answers,
  createCtx,
  createLogger,
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { withDefaultAnswers } from "../src/answers";
import { addCommand } from "../src/commands/add";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { resolveTerraformContract } from "../src/modules/terraform/contract";
import { renderTree } from "../src/modules/terraform/tree";
import { outcomeExit } from "../src/results/command-io";

const TF = "infra/terraform";
const SIBLINGS = {
  db: { appRole: "app_user" },
  "backend-workers": { environments: "dev,prd" },
};
const ISOLATED: Answers = { stateScope: "shared,prd:environment" };

function files(answers: Answers): ReadonlyMap<string, string> {
  return renderTree("demo", answers, SIBLINGS).files;
}

function get(rendered: ReadonlyMap<string, string>, path: string): string {
  return rendered.get(`${TF}/${path}`) ?? "";
}

describe("stateScope", () => {
  test("shared everywhere renders what it always did: one bucket, one key pair, no root lookup", () => {
    const rendered = files({});
    expect(get(rendered, "envs/prd/versions.tf")).toContain(
      'bucket                      = "demo-tfstate"',
    );
    expect(get(rendered, "bootstrap/main.tf")).not.toContain("tfstate_");
    expect(get(rendered, "bin/tf")).not.toContain("root_environment");
    expect(get(rendered, "bin/write-token-keys")).toContain(
      "write_state_key ro R2_STATE_RO\nwrite_state_key rw R2_STATE\n",
    );
  });

  test("an environment of its own gets a bucket, a key pair scoped to it, and bin/tf reads its keys", () => {
    const rendered = files(ISOLATED);
    expect(get(rendered, "envs/prd/versions.tf")).toContain(
      'bucket                      = "demo-tfstate-prd"',
    );
    expect(get(rendered, "envs/dev/versions.tf")).toContain(
      'bucket                      = "demo-tfstate"',
    );
    const main = get(rendered, "bootstrap/main.tf");
    expect(main).toContain('resource "cloudflare_r2_bucket" "tfstate_prd" {');
    expect(main).toContain('name       = "demo-tfstate-prd"');
    expect(main.match(/prevent_destroy = true/g)).toHaveLength(2);
    const tokens = get(rendered, "bootstrap/state-tokens.tf");
    expect(tokens).toContain('name = "demo-tfstate-prd-rw"');
    expect(tokens).toContain(
      `tfstate_prd = jsonencode({ "com.cloudflare.edge.r2.bucket.\${var.cloudflare_account_id}_\${cloudflare_r2_bucket.tfstate_prd.jurisdiction}_\${cloudflare_r2_bucket.tfstate_prd.name}" = "*" })`,
    );
    expect(tokens).toContain(
      'tfstate_prd = ["Workers R2 Storage Bucket Item Read"]',
    );
    expect(get(rendered, "bin/write-token-keys")).toContain(
      "write_state_key ro_prd R2_STATE_PRD_RO\nwrite_state_key rw_prd R2_STATE_PRD_RW",
    );
    const tf = get(rendered, "bin/tf");
    expect(tf).toContain("  */envs/prd) root_environment=prd ;;");
    expect(tf).toContain("  prd) state_key=R2_STATE_PRD_RW ;;");
  });

  test("the contract names each root's own state keys, as its state backend gives them", () => {
    const contract = resolveTerraformContract("demo", ISOLATED);
    expect(contract.stateKeys("prd")?.ro.accessKeyId).toBe(
      "R2_STATE_PRD_RO_ACCESS_KEY_ID",
    );
    expect(contract.stateKeys("dev")?.rw.secretAccessKey).toBe(
      "R2_STATE_SECRET_ACCESS_KEY",
    );
    const s3 = resolveTerraformContract("demo", {
      stateBackend: "s3",
      stateBucket: "acme-state",
    });
    expect(s3.stateKeys("dev")).toBeUndefined();
  });

  test("a bucket of its own needs a backend that creates buckets", () => {
    expect(() =>
      files({ ...ISOLATED, stateBackend: "s3", stateBucket: "acme-state" }),
    ).toThrow(
      "terraform: stateScope gives prd a state bucket of its own, which stateBackend s3 cannot create",
    );
  });

  test("a retained bucket gets a removed block that never destroys it", () => {
    const main = get(files({ retainedState: "prd" }), "bootstrap/main.tf");
    expect(main).toContain(
      "removed {\n  from = cloudflare_r2_bucket.tfstate_prd\n  lifecycle {\n    destroy = false\n  }\n}",
    );
    expect(main).not.toContain('"tfstate_prd"');
  });
});

describe("tokens per environment for the jobs a root uses", () => {
  const TOKENS = "workers:dev,workers:prd,hyperdrive,r2,plan,deploy";

  test("issues one token per environment, and bin/tf reads the root's own first", () => {
    const rendered = files({ tokens: TOKENS });
    const tokens = get(rendered, "bootstrap/tokens.tf");
    expect(tokens).toContain('name = "demo-workers-dev"');
    expect(tokens).toContain('name = "demo-workers-prd"');
    expect(tokens).not.toContain('name = "demo-workers"');
    const tf = get(rendered, "bin/tf");
    expect(tf).toContain("root_environment=prd");
    expect(tf).toContain('has_key "$(own_token_key "$job")"');
  });

  test("a job listed per environment must cover every environment", () => {
    expect(() => files({ tokens: "workers:dev,hyperdrive,plan" })).toThrow(
      "terraform: tokens leaves out workers:prd",
    );
  });
});

describe("bin/tf picks each root's own credentials", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-tf-script-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function key(name: string, value: string): void {
    writeFileSync(join(dir, "keys", `.DEMO_${name}`), value);
  }

  test.skipIf(Bun.which("bash") === null)(
    "prd reads its own state key and token, dev the shared ones",
    () => {
      const fake = join(dir, "fake-terraform");
      writeFileSync(
        fake,
        `#!/usr/bin/env bash\nprintf "%s|%s|%s\\n" "$AWS_ACCESS_KEY_ID" "\${TF_VAR_cloudflare_workers_token:-}" "\${TF_VAR_cloudflare_hyperdrive_token:-}"\n`,
      );
      chmodSync(fake, 0o755);
      const rendered = renderTree(
        "demo",
        {
          ...ISOLATED,
          tokens: "workers:dev,workers:prd,hyperdrive,plan,deploy",
          terraformBinary: fake,
        },
        SIBLINGS,
      ).files;
      for (const [path, content] of rendered) {
        mkdirSync(join(dir, path, ".."), { recursive: true });
        writeFileSync(join(dir, path), content);
      }
      mkdirSync(join(dir, "keys"));
      key("CLOUDFLARE_ACCOUNT_ID", "acct");
      key("R2_STATE_ACCESS_KEY_ID", "shared-state");
      key("R2_STATE_SECRET_ACCESS_KEY", "shared-secret");
      key("R2_STATE_PRD_RW_ACCESS_KEY_ID", "prd-state");
      key("R2_STATE_PRD_RW_SECRET_ACCESS_KEY", "prd-secret");
      key("CLOUDFLARE_WORKERS_DEV_API_TOKEN", "workers-dev");
      key("CLOUDFLARE_WORKERS_PRD_API_TOKEN", "workers-prd");
      key("CLOUDFLARE_HYPERDRIVE_API_TOKEN", "hyperdrive");
      const tf = (root: string) =>
        Bun.spawnSync(
          ["bash", `${TF}/bin/tf`, `-chdir=${TF}/envs/${root}`, "plan"],
          {
            cwd: dir,
            env: {
              PATH: process.env.PATH ?? "",
              HOME: dir,
              DEMO_KEYS_DIR: join(dir, "keys"),
            },
          },
        );
      const prd = tf("prd");
      expect(prd.stderr.toString()).toBe("");
      expect(prd.stdout.toString()).toBe("prd-state|workers-prd|hyperdrive\n");
      expect(tf("dev").stdout.toString()).toBe(
        "shared-state|workers-dev|hyperdrive\n",
      );
    },
  );
});

describe("a state bucket leaving bootstrap", () => {
  const MODULES: readonly BuiltInModuleId[] = [
    "base",
    "biome",
    "anbase",
    "shared",
    "db",
    "backend",
    "compose",
    "terraform",
  ];
  const OK = { stdout: "", stderr: "", exitCode: 0 };
  const offline: UpgradeExec = async () => OK;
  const noFormat = async () => {};
  let dir = "";
  let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-tf-state-"));
    spyOn(console, "log").mockImplementation(() => {});
    spyOn(console, "warn").mockImplementation(() => {});
    errorSpy = spyOn(console, "error").mockImplementation(() => {});
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
    ctx.exec = async () => OK;
    const modules = modulesByIds(MODULES);
    await run(ctx, modules, {
      answers: withDefaultAnswers(modules, { terraform: ISOLATED }),
    });
  });
  afterEach(() => {
    mock.restore();
    rmSync(dir, { recursive: true, force: true });
  });

  const main = () => readFileSync(join(dir, TF, "bootstrap/main.tf"), "utf8");
  const errors = () =>
    errorSpy.mock.calls.map((call) => call.join(" ")).join("\n");
  const upgrade = (answers: string[]) =>
    upgradeCommand({
      moduleIds: ["terraform"],
      apply: true,
      adopt: [],
      keep: [],
      take: [],
      answers,
      assumeDefaults: false,
      cwd: dir,
      modules: listBuiltInModules(),
      format: noFormat,
      formatWritten: noFormat,
      exec: offline,
    }).then(outcomeExit);

  test("anbase upgrade refuses unless retainedState names it", async () => {
    const before = main();
    expect(await upgrade(["terraform.stateScope=shared"])).toBe(1);
    expect(errors()).toContain(
      "terraform: this upgrade takes the state bucket of prd out of bootstrap",
    );
    expect(errors()).toContain("--answer terraform.retainedState=prd");
    expect(main()).toBe(before);

    expect(
      await upgrade([
        "terraform.stateScope=shared",
        "terraform.retainedState=prd",
      ]),
    ).toBe(0);
    expect(main()).toContain("from = cloudflare_r2_bucket.tfstate_prd");
  });

  test("anbase add --force records it, and a bucket that comes back leaves retainedState", async () => {
    const add = (answers: string[]) =>
      addCommand({
        moduleId: "terraform",
        yes: true,
        force: true,
        cwd: dir,
        answers,
        modules: listBuiltInModules(),
        exec: offline,
      }).then(outcomeExit);
    expect(await add(["terraform.stateScope=shared"])).toBe(0);
    let recorded = await readManifest(dir);
    expect(recorded?.modules.terraform?.answers?.retainedState).toBe("prd");
    expect(main()).toContain("from = cloudflare_r2_bucket.tfstate_prd");

    expect(await add(["terraform.stateScope=shared,prd:environment"])).toBe(0);
    recorded = await readManifest(dir);
    expect(recorded?.modules.terraform?.answers?.retainedState).toBe("");
    expect(main()).toContain('resource "cloudflare_r2_bucket" "tfstate_prd"');
  });
});
