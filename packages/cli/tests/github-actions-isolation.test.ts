import { describe, expect, test } from "bun:test";
import type { Answers } from "@anbase/scaffold";
import { defaultAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { DEFAULT_SETUP_SCRIPT } from "../src/modules/github-actions/providers/github/validate";
import { renderCi } from "../src/modules/github-actions/render";
import type { SiblingAnswers } from "../src/modules/github-actions/siblings";

function defaults(id: BuiltInModuleId, extra: Answers = {}): Answers {
  const [module] = modulesByIds([id]);
  if (!module) throw new Error(`no module ${id}`);
  return { ...defaultAnswers(module), ...extra };
}

function siblings(terraform: Answers): SiblingAnswers {
  return {
    anbase: defaults("anbase", { registry: "npm" }),
    biome: {},
    turborepo: defaults("turborepo"),
    db: defaults("db", { appRole: "app_user" }),
    terraform: defaults("terraform", terraform),
    "backend-workers": defaults("backend-workers", {
      environments: "dev,prd",
    }),
  };
}

function render(terraform: Answers) {
  return renderCi("demo", defaults("github-actions"), siblings(terraform))
    .files;
}

function workflow(files: ReadonlyMap<string, string>, name: string): string {
  return files.get(`.github/workflows/${name}.yml`) ?? "";
}

describe("a root with state keys of its own", () => {
  const files = render({ stateScope: "shared,prd:environment" });

  test("its plan job maps its own read-only keys to the names bin/tf reads", () => {
    const plan = workflow(files, "tf-plan");
    expect(plan).toContain(
      `R2_STATE_PRD_RW_ACCESS_KEY_ID: \${{ secrets.R2_STATE_PRD_RO_ACCESS_KEY_ID }}`,
    );
    expect(plan).toContain(
      `R2_STATE_ACCESS_KEY_ID: \${{ secrets.R2_STATE_RO_ACCESS_KEY_ID }}`,
    );
  });

  test("its apply job reads its own read-write keys, set in its apply environment", () => {
    expect(workflow(files, "tf-apply")).toContain(
      `R2_STATE_PRD_RW_SECRET_ACCESS_KEY: \${{ secrets.R2_STATE_PRD_RW_SECRET_ACCESS_KEY }}`,
    );
    const setup = files.get(DEFAULT_SETUP_SCRIPT) ?? "";
    expect(setup).toContain(
      'set_secret "R2_STATE_PRD_RW_ACCESS_KEY_ID" "R2_STATE_PRD_RW_ACCESS_KEY_ID" "terraform-prd"',
    );
    expect(setup).toContain(
      'set_secret "R2_STATE_PRD_RO_ACCESS_KEY_ID" "R2_STATE_PRD_RO_ACCESS_KEY_ID" ""',
    );
  });
});

test("a root's own resource token reaches its apply job", () => {
  const files = render({
    tokens: "workers:dev,workers:prd,hyperdrive,plan,deploy",
  });
  const apply = workflow(files, "tf-apply");
  expect(apply).toContain(
    `CLOUDFLARE_WORKERS_PRD_API_TOKEN: \${{ secrets.CLOUDFLARE_WORKERS_PRD_API_TOKEN }}`,
  );
  expect(apply).not.toContain("secrets.CLOUDFLARE_WORKERS_API_TOKEN");
});
