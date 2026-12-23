import { describe, expect, test } from "bun:test";
import type { Answers } from "@anbase/scaffold";
import {
  resolveTerraformContract,
  syncedRootOutputs,
} from "../src/modules/terraform/contract";
import { renderTree } from "../src/modules/terraform/tree";

const TF = "infra/terraform";
const SIBLINGS = {
  db: { appRole: "app_user" },
  "backend-workers": { environments: "dev,prd" },
  storage: { r2Jurisdiction: "eu" },
};

function render(answers: Answers, siblings: Answers = SIBLINGS) {
  return renderTree("demo", answers, siblings);
}

function file(answers: Answers, path: string, siblings?: Answers): string {
  return render(answers, siblings).files.get(`${TF}/${path}`) ?? "";
}

const DNS: Answers = {
  extraTokens: "dns,email_send:dev",
  tokenPolicies: [
    "dns:account:Email Sending Write",
    "dns:zone:example.com:Zone Read",
    "dns:zone:example.com:DNS Write",
    "workers:zone:example.com:Workers Routes Write",
    "plan:zone:example.com:DNS Read",
    "email_send:account:Email Sending Write",
  ].join(","),
};

describe("tokens for resources the project manages itself", () => {
  const tokens = file(DNS, "bootstrap/tokens.tf");

  test("issues the project's tokens next to the adapter's, named like them", () => {
    expect(tokens).toContain('name = "demo-dns"');
    expect(tokens).toContain('name = "demo-email-send-dev"');
    expect(tokens).toContain("email_send_dev = {");
  });

  test("adds zone groups through a zone looked up by name", () => {
    expect(tokens).toContain('data "cloudflare_zone" "zone_example_com" {');
    expect(tokens).toContain('name = "example.com"');
    expect(tokens).toContain(
      `"zone:example.com" = jsonencode({ "com.cloudflare.api.account.zone.\${data.cloudflare_zone.zone_example_com.zone_id}" = "*" })`,
    );
    expect(tokens).toContain('"zone:example.com" = ["Workers Routes Write"]');
    expect(tokens).toContain('"zone:example.com" = ["Zone Read", "DNS Write"]');
    expect(tokens).toContain(
      'account            = ["Workers Scripts Read", "Hyperdrive Read", "Workers R2 Storage Read"]',
    );
  });

  test("a root's own project token is read before the shared one", () => {
    expect(file(DNS, "bin/tf")).toContain("own_token_key()");
  });

  test("the contract hands CI the project's tokens", () => {
    expect(resolveTerraformContract("demo", DNS).extraTokens).toEqual([
      { job: "dns", environment: undefined },
      { job: "email_send", environment: "dev" },
    ]);
  });

  test.each([
    [
      { tokenPolicies: "mail:account:Email Sending Write" },
      "terraform: tokenPolicies names mail, which bootstrap issues no token for",
    ],
    [
      { extraTokens: "dns" },
      "terraform: extraTokens names dns, which terraform.tokenPolicies gives no permission group",
    ],
    [
      { extraTokens: "workers", tokenPolicies: "workers:account:DNS Read" },
      "terraform: extraTokens names workers, which the edge adapter issues itself",
    ],
    [
      {
        extraTokens: "workers_prd",
        tokenPolicies: "workers_prd:account:DNS Read",
      },
      "terraform: extraTokens names workers_prd, the key of a built-in job's token for one environment",
    ],
    [
      { ...DNS, edge: "none" },
      "terraform: tokens, extraTokens or tokenPolicies names token jobs, but edge is none",
    ],
  ])("%p is refused", (answers, message) => {
    expect(() => render(answers)).toThrow(message);
  });
});

describe("the database and its pooler", () => {
  test("Hyperdrive names Neon's port, so a config holding it plans no change", () => {
    expect(file({}, "envs/dev/main.tf")).toContain("port     = 5432");
    expect(file({}, "modules/hyperdrive/main.tf")).toContain(
      "port     = var.port",
    );
  });

  test("neonDatabaseName names the Neon database and its owner, apart from db's", () => {
    const main = file({ neonDatabaseName: "globex" }, "envs/prd/main.tf");
    expect(main).toContain('database_name = "globex"');
    expect(main).toContain('owner_role    = "globex_owner"');
    expect(file({}, "envs/prd/main.tf")).toContain('database_name = "app"');
  });
});

describe("adopting resources that already exist", () => {
  const IMPORTS: Answers = {
    imports: [
      "dev:neon=shiny-cell-31746257",
      "dev:hyperdrive=0123456789abcdef0123456789abcdef",
      "dev:r2",
      "dev:workers/demo-backend-dev",
      "prd:workers/demo-backend-prd=5f3c",
      "dev:app-role",
    ].join(","),
    bootstrapImports: "state,token/workers=abc123,state-token/ro=def456",
  };

  test("each entry becomes an import block with its provider's id", () => {
    const dev = file(IMPORTS, "envs/dev/imports.tf");
    expect(dev).toContain(
      'import {\n  to = module.neon.neon_project.this\n  id = "shiny-cell-31746257"\n}',
    );
    expect(dev).toContain(
      `to = module.hyperdrive.cloudflare_hyperdrive_config.this\n  id = "\${var.cloudflare_account_id}/0123456789abcdef0123456789abcdef"`,
    );
    expect(dev).toContain(
      `to = module.r2.cloudflare_r2_bucket.this\n  id = "\${var.cloudflare_account_id}/demo-dev-files/eu"`,
    );
    expect(dev).toContain(
      `to = module.worker_demo_backend_dev.cloudflare_worker.this["demo-backend-dev"]\n  id = "\${var.cloudflare_account_id}/demo-backend-dev"`,
    );
    expect(dev).toContain(
      'to = module.postgres.postgresql_role.this\n  id = "app_user"',
    );
    expect(file(IMPORTS, "envs/prd/imports.tf")).toContain(
      `id = "\${var.cloudflare_account_id}/5f3c"`,
    );
    const bootstrap = file(IMPORTS, "bootstrap/imports.tf");
    expect(bootstrap).toContain(
      `to = cloudflare_r2_bucket.tfstate\n  id = "\${var.cloudflare_account_id}/demo-tfstate/default"`,
    );
    expect(bootstrap).toContain(
      `to = cloudflare_account_token.api["workers"]\n  id = "\${var.cloudflare_account_id}/abc123"`,
    );
    expect(bootstrap).toContain('to = cloudflare_account_token.state["ro"]');
  });

  test("no entry, no imports file", () => {
    expect(render({}).files.has(`${TF}/envs/dev/imports.tf`)).toBe(false);
    expect(render({}).files.has(`${TF}/bootstrap/imports.tf`)).toBe(false);
  });

  test.each([
    [
      { imports: "dev:neon" },
      "imports entry dev:neon needs its Neon project id",
    ],
    [{ imports: "dev:hyperdrive" }, "needs its Hyperdrive config id"],
    [
      { imports: "dev:r2=x" },
      "imports entry dev:r2 takes its import id from the config; drop =x.",
    ],
    [
      { bootstrapImports: "token/workers" },
      "bootstrapImports entry token/workers needs its token id",
    ],
    [
      { imports: "stg:r2" },
      "terraform: imports names stg, which is not one of terraform.environments",
    ],
  ])("%p is refused", (answers, message) => {
    expect(() => render(answers)).toThrow(message);
  });

  test("an entry for something the root does not render warns and imports nothing", () => {
    const tree = render(
      { imports: "dev:r2", bootstrapImports: "token/dns=1" },
      { "backend-workers": { environments: "dev,prd" } },
    );
    expect(tree.warnings).toContain(
      "terraform: imports names dev:r2, which that root does not render, so nothing imports it; drop the entry.",
    );
    expect(tree.warnings).toContain(
      "terraform: bootstrapImports names token/dns, which bootstrap does not create, so nothing imports it; drop the entry.",
    );
    expect(tree.files.has(`${TF}/envs/dev/imports.tf`)).toBe(false);
  });
});

describe("roots the project keeps by hand", () => {
  test("the contract lists them by path from the project root", () => {
    expect(
      resolveTerraformContract("demo", { extraRoots: "dns:hand/dns" })
        .extraRoots,
    ).toEqual([{ name: "dns", path: `${TF}/hand/dns` }]);
  });

  test.each([
    [
      { extraRoots: "dns:envs/dev" },
      "extraRoots puts dns at envs/dev, which the generated tree uses",
    ],
    [{ extraRoots: "dns:modules/x" }, "extraRoots puts dns at modules/x"],
    [
      { extraRoots: "dev:hand/dev" },
      "extraRoots names dev, which is an environment",
    ],
  ])("%p is refused", (answers, message) => {
    expect(() => render(answers)).toThrow(message);
  });
});

test("synced outputs name the answer and the entry each root fills", () => {
  expect(syncedRootOutputs("demo", {}, SIBLINGS)).toEqual([
    {
      module: "db",
      answer: "hyperdriveIds",
      output: "hyperdrive_id",
      environment: "dev",
      labels: ["dev:"],
    },
    {
      module: "db",
      answer: "hyperdriveIds",
      output: "hyperdrive_id",
      environment: "prd",
      labels: ["prd:"],
    },
    {
      module: "storage",
      answer: "r2Buckets",
      output: "r2_bucket",
      environment: "dev",
      labels: ["dev:"],
    },
    {
      module: "storage",
      answer: "r2Buckets",
      output: "r2_bucket",
      environment: "prd",
      labels: ["prd:"],
    },
  ]);
});
