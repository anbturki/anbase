import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Answers } from "@anbase/scaffold";
import { AnswerError, defaultAnswers, parseAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { renderCi } from "../src/modules/github-actions/render";
import { projectPathWarning } from "../src/modules/github-actions/repository-root";
import type { SiblingAnswers } from "../src/modules/github-actions/siblings";

const SYNC = ".github/bin/sync-workflows";
// These tests run the generated bash several times.
const SPAWN_TIMEOUT_MS = 30_000;

function defaults(id: BuiltInModuleId, extra: Answers = {}): Answers {
  const [module] = modulesByIds([id]);
  if (!module) throw new Error(`no module ${id}`);
  return { ...defaultAnswers(module), ...extra };
}

const SIBLINGS: SiblingAnswers = {
  anbase: defaults("anbase", { registry: "npm" }),
  biome: {},
  turborepo: defaults("turborepo"),
  db: defaults("db", { appRole: "app_user" }),
  terraform: defaults("terraform"),
  "backend-workers": defaults("backend-workers", { environments: "dev,prd" }),
};

function render(answers: Answers = {}) {
  return renderCi("demo", defaults("github-actions", answers), SIBLINGS).files;
}

function workflow(files: ReadonlyMap<string, string>, name: string): string {
  return files.get(`.github/workflows/${name}.yml`) ?? "";
}

const IN_APP = render({ projectPath: "app", applyMode: "saved" });

let scratch = "";

interface Step {
  readonly uses?: unknown;
  readonly run?: unknown;
  readonly name?: unknown;
  readonly "working-directory"?: unknown;
}

function jobsOf(text: string): Record<string, { readonly steps?: Step[] }> {
  const parsed = Bun.YAML.parse(text) as {
    jobs?: Record<string, { steps?: Step[] }>;
  };
  return parsed.jobs ?? {};
}

/** Writes the rendered files under <scratch>/app and returns the sync script's path. */
async function writeProject(
  files: ReadonlyMap<string, string>,
  syncPath: string,
): Promise<string> {
  scratch = mkdtempSync(join(tmpdir(), "anbase-sync-workflows-"));
  const project = join(scratch, "app");
  for (const [path, content] of files) {
    const target = join(project, path);
    mkdirSync(dirname(target), { recursive: true });
    await Bun.write(target, content);
  }
  const script = join(project, syncPath);
  chmodSync(script, 0o755);
  return script;
}
afterEach(() => {
  if (scratch !== "") rmSync(scratch, { recursive: true, force: true });
  scratch = "";
});

describe("github-actions.projectPath", () => {
  test("by default nothing runs from another directory and no sync script is written", () => {
    const files = render();
    expect(files.has(SYNC)).toBe(false);
    for (const name of ["ci", "tf-plan", "tf-apply", "deploy"]) {
      expect(workflow(files, name)).not.toContain("working-directory: app\n");
    }
    expect(workflow(files, "ci")).toContain("working-directory: packages/db");
  });

  test("every workflow runs its steps from the project", () => {
    for (const name of ["ci", "tf-plan", "tf-apply", "deploy"]) {
      expect(workflow(IN_APP, name)).toContain(
        "defaults:\n  run:\n    shell: bash\n    working-directory: app\n",
      );
    }
  });

  test("step directories, the Bun version file and artifacts start at the repository root", () => {
    const ci = workflow(IN_APP, "ci");
    expect(ci).toContain("working-directory: app/packages/db");
    expect(ci).toContain("bun-version-file: app/package.json");
    const deploy = workflow(IN_APP, "deploy");
    expect(deploy).toContain("working-directory: app/apps/backend");
    expect(deploy).toContain("uses: ./.github/workflows/ci.yml");
    expect(workflow(IN_APP, "tf-plan")).toContain(
      "path: app/infra/terraform/envs/dev/tfplan.gpg",
    );
    expect(workflow(IN_APP, "tf-apply")).toContain(
      "path: app/infra/terraform/envs/dev",
    );
  });

  test("path filters name the project's files, the workflow files the root's", () => {
    const plan = render({
      projectPath: "app",
      planPaths: "apps/*/wrangler.jsonc,!docs/**",
    });
    const text = workflow(plan, "tf-plan");
    expect(text).toContain("- app/infra/terraform/**");
    expect(text).toContain("- .github/workflows/tf-plan.yml");
    expect(text).toContain("- .github/workflows/tf-apply.yml");
    expect(text).toContain("- app/apps/*/wrangler.jsonc");
    expect(text).toContain('- "!app/docs/**"');
  });

  test("ci checks the repository root runs these workflows", () => {
    expect(workflow(IN_APP, "ci")).toContain(`run: bash ${SYNC} --check`);
    const script = IN_APP.get(SYNC) ?? "";
    expect(script).toContain(
      "for file in ci.yml tf-plan.yml tf-apply.yml deploy.yml; do",
    );
  });

  test(
    "the sync script copies the workflows to the repository root, and --check fails until it has",
    async () => {
      const script = await writeProject(IN_APP, SYNC);
      const check = () => Bun.spawnSync(["bash", script, "--check"]);

      const before = check();
      expect(before.exitCode).toBe(1);
      expect(before.stdout.toString()).toContain(
        "::error file=.github/workflows/ci.yml::.github/workflows/ci.yml is not the workflow app/.github/workflows/ci.yml holds",
      );
      const sync = Bun.spawnSync(["bash", script]);
      expect(sync.exitCode).toBe(0);
      expect(sync.stdout.toString()).toContain(
        "copied .github/workflows/deploy.yml",
      );
      expect(
        await Bun.file(join(scratch, ".github/workflows/ci.yml")).text(),
      ).toBe(workflow(IN_APP, "ci"));
      expect(check().exitCode).toBe(0);

      await Bun.write(join(scratch, ".github/workflows/ci.yml"), "edited\n");
      expect(check().exitCode).toBe(1);
      expect(Bun.spawnSync(["bash", script, "--nope"]).exitCode).toBe(2);
    },
    SPAWN_TIMEOUT_MS,
  );

  test(
    "a setup script at the project root puts the sync script there, and it finds the repository root",
    async () => {
      const files = render({ projectPath: "app", setupScript: "setup-ci" });
      expect(files.has("sync-workflows")).toBe(true);
      const script = await writeProject(files, "sync-workflows");
      expect(Bun.spawnSync(["bash", script]).exitCode).toBe(0);
      expect(
        await Bun.file(join(scratch, ".github/workflows/ci.yml")).text(),
      ).toBe(workflow(files, "ci"));
      expect(Bun.spawnSync(["bash", script, "--check"]).exitCode).toBe(0);
    },
    SPAWN_TIMEOUT_MS,
  );

  test("no run step starts before the checkout in the project's directory", () => {
    const files = render({
      projectPath: "app",
      applyMode: "saved",
      driftCheck: true,
    });
    const offenders: string[] = [];
    for (const [path, text] of files) {
      if (!path.startsWith(".github/workflows/")) continue;
      for (const [id, job] of Object.entries(jobsOf(text))) {
        for (const step of job.steps ?? []) {
          if (String(step.uses ?? "").startsWith("actions/checkout@")) break;
          if (
            step.run !== undefined &&
            step["working-directory"] === undefined
          ) {
            offenders.push(`${path} ${id}: ${String(step.name ?? step.run)}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
    expect(workflow(files, "tf-apply")).toContain(
      "name: Check the plan run\n        working-directory: .\n",
    );
  });

  test("the drift check's annotation names the manifest from the repository root", () => {
    const plan = workflow(
      render({ projectPath: "app", driftCheck: true }),
      "tf-plan",
    );
    expect(plan).toContain("::error file=app/.anbase/manifest.json::");
    expect(plan).toContain("- app/.anbase/manifest.json");
  });

  test.each(["../app", "/app", "app/", "./app", "a b"])(
    "refuses projectPath %s",
    (value) => {
      expect(() =>
        parseAnswers(
          [`github-actions.projectPath=${value}`],
          modulesByIds(["github-actions"]),
        ),
      ).toThrow(AnswerError);
    },
  );
});

describe("the project's place in its repository", () => {
  function repository(): string {
    scratch = mkdtempSync(join(tmpdir(), "anbase-repository-root-"));
    mkdirSync(join(scratch, ".git"));
    mkdirSync(join(scratch, "nested/app"), { recursive: true });
    return scratch;
  }

  test("names the answer to set when the project is a subfolder", () => {
    const root = repository();
    expect(projectPathWarning(join(root, "nested/app"), undefined)).toContain(
      "set --answer github-actions.projectPath=nested/app",
    );
  });

  test("says nothing when the answer matches, or outside a repository", () => {
    const root = repository();
    expect(
      projectPathWarning(join(root, "nested/app"), "nested/app"),
    ).toBeUndefined();
    expect(projectPathWarning(root, undefined)).toBeUndefined();
    expect(projectPathWarning(tmpdir(), undefined)).toBeUndefined();
  });

  test("a wrong answer is named with the right one", () => {
    const root = repository();
    expect(projectPathWarning(root, "app")).toBe(
      "github-actions: projectPath is app, but this project is its git repository's root; set it to empty with --answer github-actions.projectPath=",
    );
  });
});
