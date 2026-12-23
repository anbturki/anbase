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
import { ACTION_PINS } from "../src/modules/github-actions/pins";
import { DEFAULT_SETUP_SCRIPT } from "../src/modules/github-actions/providers/github/validate";
import { renderCi } from "../src/modules/github-actions/render";

function defaults(id: BuiltInModuleId, extra: Answers = {}): Answers {
  const [module] = modulesByIds([id]);
  if (!module) throw new Error(`no module ${id}`);
  return { ...defaultAnswers(module), ...extra };
}

function render(answers: Answers) {
  return renderCi("demo", defaults("github-actions", answers), {
    anbase: defaults("anbase", { registry: "npm" }),
    biome: {},
    turborepo: defaults("turborepo"),
    db: defaults("db"),
    terraform: defaults("terraform"),
  }).files;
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

function steps(parsed: Parsed, job: string): Parsed[] {
  const found = record(record(parsed.jobs)[job]).steps;
  return Array.isArray(found) ? found.map(record) : [];
}

function named(list: readonly Parsed[], name: string): Parsed {
  const found = list.find((step) => step.name === name);
  if (found === undefined) throw new Error(`no step ${name}`);
  return found;
}

const SAVED = { applyMode: "saved" };

describe("applyMode=saved", () => {
  const files = render(SAVED);

  test("tf-plan encrypts a plan with changes and uploads it, only outside pull requests", () => {
    const plan = steps(workflow(files, "tf-plan"), "plan-dev");
    expect(named(plan, "Plan").id).toBe("plan");
    const encrypt = named(plan, "Encrypt the plan");
    const saveIf =
      "(github.event_name == 'push' || github.event_name == 'workflow_dispatch') && steps.plan.outputs.changes == 'true'";
    expect(encrypt.if).toBe(saveIf);
    expect(encrypt.env).toEqual({
      TF_PLAN_PASSPHRASE: `\${{ secrets.TF_PLAN_PASSPHRASE }}`,
    });
    const pin = ACTION_PINS.uploadArtifact;
    const upload = plan.find(
      (step) => step.uses === `${pin.repository}@${pin.sha}`,
    );
    expect(upload?.if).toBe(saveIf);
    expect(upload?.with).toEqual({
      name: "tfplan-dev",
      path: "infra/terraform/envs/dev/tfplan.gpg",
      "if-no-files-found": "error",
      "retention-days": 3,
    });
  });

  test("tf-apply takes the plan run, checks it, and applies its plan without planning again", () => {
    const apply = workflow(files, "tf-apply");
    const dispatch = record(record(apply.on).workflow_dispatch);
    expect(record(dispatch.inputs).plan_run_id).toEqual({
      description: "tf-plan run on main whose saved plan to apply",
      type: "string",
      required: true,
    });
    const job = record(record(apply.jobs)["apply-prd"]);
    expect(job.permissions).toEqual({ contents: "read", actions: "read" });
    const list = steps(apply, "apply-prd");
    expect(list[0]?.name).toBe("Check the plan run");
    expect(record(list[0]?.env).PLAN_RUN_ID).toBe(`\${{ inputs.plan_run_id }}`);
    const pin = ACTION_PINS.downloadArtifact;
    const download = list.find(
      (step) => step.uses === `${pin.repository}@${pin.sha}`,
    );
    expect(record(download?.with)["run-id"]).toBe(`\${{ inputs.plan_run_id }}`);
    expect(record(download?.with).name).toBe("tfplan-prd");
    expect(list.some((step) => step.name === "Plan")).toBe(false);
    expect(String(named(list, "Apply").run)).toContain(
      "apply -no-color tfplan",
    );
  });

  test("no script expands an input or a secret; each reads it from env", () => {
    for (const name of ["tf-plan", "tf-apply"]) {
      const parsed = workflow(files, name);
      for (const job of Object.keys(record(parsed.jobs))) {
        for (const step of steps(parsed, job)) {
          expect(String(step.run ?? "")).not.toContain(`\${{`);
        }
      }
    }
  });

  test("setup-ci sets the passphrase on the repository", () => {
    expect(files.get(DEFAULT_SETUP_SCRIPT)).toContain(
      'set_secret "TF_PLAN_PASSPHRASE" "TF_PLAN_PASSPHRASE" ""',
    );
  });

  test("planRetentionDays and a renamed secret reach the steps", () => {
    const other = render({
      ...SAVED,
      planRetentionDays: 7,
      secretNames: "TF_PLAN_PASSPHRASE:PLAN_KEY",
    });
    const plan = steps(workflow(other, "tf-plan"), "plan-dev");
    expect(named(plan, "Encrypt the plan").env).toEqual({
      TF_PLAN_PASSPHRASE: `\${{ secrets.PLAN_KEY }}`,
    });
    expect(JSON.stringify(plan)).toContain('"retention-days":7');
  });

  test("the default keeps the one-job apply", () => {
    const apply = steps(workflow(render({}), "tf-apply"), "apply-prd");
    expect(named(apply, "Plan").run).toContain("plan -no-color -out=tfplan");
    expect(JSON.stringify(apply)).not.toContain("download-artifact");
  });

  test("saved without tf-plan is refused", () => {
    expect(() => render({ ...SAVED, workflows: "ci,tf-apply" })).toThrow(
      "github-actions: applyMode saved applies the plan tf-plan saves, so workflows must list both tf-plan and tf-apply.",
    );
  });
});

// gpg's agent socket lives in GNUPGHOME, and a socket path must stay under
// about 100 bytes, which the macOS tmpdir alone nearly uses up.
const SHORT_TMP = "/tmp";

describe("the saved-plan scripts, run", () => {
  let dir = "";
  let gnupg = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-saved-plan-"));
    gnupg = mkdtempSync(join(SHORT_TMP, "gpg-"));
    chmodSync(gnupg, 0o700);
  });
  afterEach(() => {
    Bun.spawnSync(["gpgconf", "--kill", "gpg-agent"], {
      env: { ...process.env, GNUPGHOME: gnupg },
      stdout: "ignore",
      stderr: "ignore",
    });
    rmSync(dir, { recursive: true, force: true });
    rmSync(gnupg, { recursive: true, force: true });
  });

  const tools = ["bash", "gpg", "jq"].every((tool) => Bun.which(tool) !== null);
  const files = render(SAVED);

  // gpg's agent keeps inherited pipes open, so output is not captured.
  function runStep(step: Parsed, env: Record<string, string>) {
    return Bun.spawnSync(["bash", "-eo", "pipefail", "-c", String(step.run)], {
      cwd: dir,
      stdout: "ignore",
      stderr: "ignore",
      env: {
        PATH: `${dir}/bin:${process.env.PATH ?? ""}`,
        HOME: dir,
        GNUPGHOME: gnupg,
        TF_ROOT: "root",
        ...env,
      },
    });
  }

  test.skipIf(!tools)("encrypt then decrypt gives the plan back", () => {
    mkdirSync(join(dir, "root"));
    writeFileSync(join(dir, "root/tfplan"), "plan bytes\u0000\u0001");
    const passphrase = { TF_PLAN_PASSPHRASE: "correct horse" };
    const plan = steps(workflow(files, "tf-plan"), "plan-dev");
    const encrypted = runStep(named(plan, "Encrypt the plan"), passphrase);
    expect(encrypted.exitCode).toBe(0);
    expect(() => readFileSync(join(dir, "root/tfplan"))).toThrow();
    const apply = steps(workflow(files, "tf-apply"), "apply-dev");
    const decrypted = runStep(named(apply, "Decrypt the plan"), passphrase);
    expect(decrypted.exitCode).toBe(0);
    expect(readFileSync(join(dir, "root/tfplan"), "utf8")).toBe(
      "plan bytes\u0000\u0001",
    );
    const wrong = runStep(named(apply, "Decrypt the plan"), {
      TF_PLAN_PASSPHRASE: "wrong",
    });
    expect(wrong.exitCode).not.toBe(0);
  });

  test.skipIf(!tools)(
    "the run check takes only a successful tf-plan job for this environment on this commit",
    () => {
      mkdirSync(join(dir, "bin"));
      const check = named(
        steps(workflow(files, "tf-apply"), "apply-dev"),
        "Check the plan run",
      );
      const fakeGh = (json: string) => {
        writeFileSync(join(dir, "run.json"), json);
        writeFileSync(
          join(dir, "bin/gh"),
          `#!/usr/bin/env bash\ncat "${dir}/run.json"\n`,
        );
        chmodSync(join(dir, "bin/gh"), 0o755);
      };
      const run = (fields: Parsed) =>
        JSON.stringify({
          workflowName: "tf-plan",
          event: "push",
          headBranch: "main",
          headSha: "abc",
          jobs: [{ name: "plan dev", conclusion: "success" }],
          ...fields,
        });
      const env = {
        PLAN_RUN_ID: "42",
        GITHUB_SHA: "abc",
        GITHUB_REPOSITORY: "o/r",
      };
      fakeGh(run({}));
      expect(runStep(check, env).exitCode).toBe(0);
      for (const bad of [
        { headSha: "other" },
        { event: "pull_request" },
        { event: "pull_request_target" },
        { event: "schedule" },
        { headBranch: "feature" },
        { workflowName: "ci" },
        { jobs: [{ name: "plan prd", conclusion: "success" }] },
        { jobs: [{ name: "plan dev", conclusion: "failure" }] },
      ]) {
        fakeGh(run({ event: "workflow_dispatch" }));
        expect(runStep(check, env).exitCode).toBe(0);
        fakeGh(run(bad));
        expect({ bad, exit: runStep(check, env).exitCode }).toEqual({
          bad,
          exit: 1,
        });
      }
      fakeGh(run({}));
      expect(
        runStep(check, { ...env, PLAN_RUN_ID: "42; rm -rf /" }).exitCode,
      ).toBe(1);
    },
  );
});
