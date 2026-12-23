import { describe, expect, test } from "bun:test";
import type { Answers } from "@anbase/scaffold";
import { AnswerError } from "../src/answers";
import { checkTerraformAnswers } from "../src/modules/terraform/answers";
import { renderTree } from "../src/modules/terraform/tree";

const TF = "infra/terraform";

function render(answers: Answers, siblings: Answers = {}) {
  return renderTree("demo", answers, siblings);
}

function file(answers: Answers, path: string, siblings?: Answers): string {
  return render(answers, siblings).files.get(`${TF}/${path}`) ?? "";
}

const MEDIA: Answers = {
  r2Buckets: "dev:demo-media-dev,prd:demo-media:weur",
  r2Cors:
    "prd:demo-media:GET,HEAD:https://example.com,https://www.example.com;prd:demo-media:PUT:https://example.com",
  r2CorsHeaders: "prd:demo-media:content-type",
  r2Lifecycle: "prd:demo-media:tmp/:1,prd:demo-media::365",
  region: "r2:enam",
};

describe("terraform.r2Buckets", () => {
  test("creates a bucket per entry with no Workers module, location per bucket else the r2 region", () => {
    const dev = file(MEDIA, "envs/dev/main.tf");
    const prd = file(MEDIA, "envs/prd/main.tf");
    expect(dev).toContain('module "r2_demo_media_dev" {');
    expect(dev).toContain('source = "../../modules/r2-bucket"');
    expect(dev).toMatch(/location += "enam"/);
    expect(dev).toMatch(/cors_rules += \[\]/);
    expect(dev).toMatch(/lifecycle_rules += \[\]/);
    expect(dev).toMatch(/abort_multipart_after_seconds = 604800/);
    expect(prd).toContain('module "r2_demo_media" {');
    expect(prd).toMatch(/location += "weur"/);
    expect(prd).toContain("cloudflare = cloudflare.r2");
  });

  test("passes the CORS and lifecycle rules to the bucket module", () => {
    const prd = file(MEDIA, "envs/prd/main.tf");
    expect(prd).toContain(
      '= [{ methods = ["GET", "HEAD"], origins = ["https://example.com", "https://www.example.com"], headers = ["content-type"] }, { methods = ["PUT"], origins = ["https://example.com"], headers = ["content-type"] }]',
    );
    expect(prd).toContain(
      '= [{ id = "delete-tmp", prefix = "tmp/", delete_after_seconds = 86400 }, { id = "delete-all", prefix = "", delete_after_seconds = 31536000 }]',
    );
  });

  test("writes a guarded bucket module with CORS and lifecycle resources", () => {
    const main = file(MEDIA, "modules/r2-bucket/main.tf");
    expect(main).toContain('resource "cloudflare_r2_bucket" "this" {');
    expect(main).toContain("prevent_destroy = true");
    expect(main).toContain('resource "cloudflare_r2_bucket_cors" "this" {');
    expect(main).toContain("count = length(var.cors_rules) > 0 ? 1 : 0");
    expect(main).toContain(
      'resource "cloudflare_r2_bucket_lifecycle" "this" {',
    );
    expect(main).toContain(
      'id                                 = "abort-multipart-uploads"',
    );
    expect(main).toContain("max_age = var.abort_multipart_after_seconds");
    expect(file(MEDIA, "modules/r2/main.tf")).toBe("");
  });

  test("an unguarded environment sources the destroyable twin", () => {
    const answers = { ...MEDIA, preventDestroy: "true,dev:false" };
    expect(file(answers, "envs/dev/main.tf")).toContain(
      'source = "../../modules/r2-bucket-destroyable"',
    );
    expect(
      file(answers, "modules/r2-bucket-destroyable/main.tf"),
    ).not.toContain("prevent_destroy");
  });

  test("issues the r2 token and a plan token for the buckets", () => {
    const tokens = file(MEDIA, "bootstrap/tokens.tf");
    expect(tokens).toMatch(/name += "demo-r2"/);
    expect(tokens).toMatch(/name += "demo-plan"/);
  });

  test("a bucket leaving the answer is kept through a removed block", () => {
    const answers = {
      ...MEDIA,
      r2Cors: "",
      r2CorsHeaders: "",
      r2Lifecycle: "",
    };
    const before = render(answers);
    expect([...(before.rendered.get("prd") ?? [])]).toContain("r2/demo-media");
    const after = render({
      ...answers,
      r2Buckets: "dev:demo-media-dev",
      retained: "prd:r2/demo-media",
    });
    const prd = after.files.get(`${TF}/envs/prd/main.tf`) ?? "";
    expect(prd).toContain("from = module.r2_demo_media");
    expect(prd).toContain("destroy = false");
  });

  test("an existing bucket is adopted through an import block", () => {
    const answers = {
      r2Buckets: "prd:demo-media",
      imports: "prd:r2/demo-media",
    };
    const imports = file(answers, "envs/prd/imports.tf");
    expect(imports).toContain(
      "to = module.r2_demo_media.cloudflare_r2_bucket.this",
    );
    expect(imports).toContain(
      `"\${var.cloudflare_account_id}/demo-media/default"`,
    );
  });

  test("with no r2Buckets answer nothing about buckets is written", () => {
    const tree = render({});
    expect(
      [...tree.files.keys()].some((path) => path.includes("r2-bucket")),
    ).toBe(false);
  });

  test.each([
    [
      { r2Buckets: "qa:demo-media" },
      "r2Buckets names qa, which is not one of terraform.environments",
    ],
    [
      { r2Buckets: "prd:demo-media,prd:demo-media" },
      "r2Buckets lists prd:demo-media twice",
    ],
    [
      { r2Cors: "prd:other:GET:https://example.com" },
      "names prd:other, a bucket that root does not create",
    ],
    [
      {
        r2Buckets: "prd:demo-media",
        r2CorsHeaders: "prd:demo-media:content-type",
      },
      "r2CorsHeaders names prd:demo-media, which terraform.r2Cors gives no rule",
    ],
    [
      {
        r2Buckets: "prd:demo-media",
        r2Lifecycle: "prd:demo-media:tmp/:1,prd:demo-media:tmp-:2",
      },
      "two rules for the prefix",
    ],
    [
      { r2Buckets: "prd:demo-media", edge: "none" },
      "names buckets, but edge is none",
    ],
  ])("refuses %j", (answers, message) => {
    expect(() => render(answers)).toThrow(message);
  });

  test("refuses the bucket storage already creates", () => {
    expect(() =>
      render(
        { r2Buckets: "prd:demo-prd-files" },
        { "backend-workers": { environments: "prd" }, storage: {} },
      ),
    ).toThrow(
      "r2Buckets lists prd:demo-prd-files, which is the prd root's storage bucket",
    );
  });

  test.each([
    { r2Buckets: "prd:Media" },
    { r2Buckets: "prd:demo-media:mars" },
    { r2Cors: "prd:demo-media:PATCH:https://example.com" },
    { r2Cors: "prd:demo-media:GET:https://example.com/path" },
    { r2Cors: 'prd:demo-media:GET:https://x.com"' },
    { r2Lifecycle: "prd:demo-media:tmp/:0" },
    { r2Lifecycle: "prd:demo-media:a,b:1" },
  ])("the answer patterns refuse %j", (answers) => {
    expect(() => checkTerraformAnswers(answers)).toThrow(AnswerError);
  });
});

describe("bucket names, the storage bucket's rules, jurisdictions and options", () => {
  const STORAGE = {
    "backend-workers": { environments: "dev,prd" },
    storage: {},
  };

  test.each([
    [
      { r2Buckets: "dev:demo-media,prd:demo-media" },
      "r2Buckets lists dev:demo-media and prd:demo-media: bucket names are unique on the Cloudflare account",
    ],
    [
      { r2Buckets: "prd:demo-tfstate" },
      "r2Buckets lists prd:demo-tfstate, which is a Terraform state bucket",
    ],
  ])("refuses %j", (answers, message) => {
    expect(() => render(answers)).toThrow(message);
  });

  test("a bucket named like another environment's storage bucket is refused", () => {
    expect(() => render({ r2Buckets: "dev:demo-prd-files" }, STORAGE)).toThrow(
      "r2Buckets lists dev:demo-prd-files, which is the prd root's storage bucket",
    );
  });

  test("the storage bucket takes rules through the bucket module, at the same address", () => {
    const answers = {
      r2Cors: "prd:demo-prd-files:GET:https://example.com",
      r2CorsExposeHeaders: "prd:demo-prd-files:ETag",
    };
    const tree = render(answers, STORAGE);
    const prd = tree.files.get(`${TF}/envs/prd/main.tf`) ?? "";
    expect(prd).toContain('module "r2" {');
    expect(prd).toContain('source = "../../modules/r2-bucket"');
    expect(prd).toContain('expose_headers = ["ETag"]');
    const dev = tree.files.get(`${TF}/envs/dev/main.tf`) ?? "";
    expect(dev).toContain('source = "../../modules/r2"');
    expect(dev).not.toContain("cors_rules");
  });

  test("without rules the storage bucket stays on modules/r2 and no bucket module is written", () => {
    const tree = render({}, STORAGE);
    expect(tree.files.get(`${TF}/envs/prd/main.tf`)).toContain(
      'source = "../../modules/r2"',
    );
    expect(
      [...tree.files.keys()].some((path) => path.includes("r2-bucket")),
    ).toBe(false);
  });

  test("a jurisdiction reaches the bucket and its import id", () => {
    const answers = {
      r2Buckets: "prd:demo-media::eu",
      imports: "prd:r2/demo-media",
    };
    expect(file(answers, "envs/prd/main.tf")).toMatch(/jurisdiction += "eu"/);
    expect(file(answers, "envs/prd/imports.tf")).toContain(
      `"\${var.cloudflare_account_id}/demo-media/eu"`,
    );
  });

  test("multipart abort days: one value for every bucket, overridden per bucket", () => {
    const answers = {
      r2Buckets: "dev:demo-media-dev,prd:demo-media",
      r2Lifecycle: "dev:demo-media-dev:tmp/:1,prd:demo-media:tmp/:1",
      r2MultipartAbortDays: "3,prd:demo-media:1",
    };
    expect(file(answers, "envs/dev/main.tf")).toMatch(
      /abort_multipart_after_seconds = 259200/,
    );
    expect(file(answers, "envs/prd/main.tf")).toMatch(
      /abort_multipart_after_seconds = 86400/,
    );
  });

  test("expose headers and max age reach every CORS rule of the bucket", () => {
    const answers = {
      r2Buckets: "prd:demo-media",
      r2Cors: "prd:demo-media:PUT:https://example.com",
      r2CorsExposeHeaders: "prd:demo-media:ETag",
      r2CorsMaxAge: "prd:demo-media:3600",
    };
    expect(file(answers, "envs/prd/main.tf")).toContain(
      '[{ methods = ["PUT"], origins = ["https://example.com"], expose_headers = ["ETag"], max_age_seconds = 3600 }]',
    );
    const main = file(answers, "modules/r2-bucket/main.tf");
    expect(main).toContain("expose_headers  = rule.expose_headers");
    expect(main).toContain("max_age_seconds = rule.max_age_seconds");
  });

  test.each([
    [
      { r2Buckets: "prd:demo-media", r2CorsMaxAge: "prd:demo-media:60" },
      "r2CorsMaxAge names prd:demo-media, which terraform.r2Cors gives no rule",
    ],
    [
      { r2Buckets: "prd:demo-media", r2MultipartAbortDays: "prd:demo-media:2" },
      "r2MultipartAbortDays names prd:demo-media, which terraform.r2Lifecycle gives no rule",
    ],
    [
      {
        r2Buckets: "prd:demo-media",
        r2Cors: "prd:demo-media:GET:*",
        r2CorsMaxAge: "prd:demo-media:90000",
      },
      "r2CorsMaxAge takes at most 86400 seconds",
    ],
  ])("refuses %j", (answers, message) => {
    expect(() => render(answers)).toThrow(message);
  });

  test.each([
    { r2Buckets: "prd:demo-media::mars" },
    { r2MultipartAbortDays: "0" },
    { r2CorsExposeHeaders: "prd:demo-media:e tag" },
  ])("the answer patterns refuse %j", (answers) => {
    expect(() => checkTerraformAnswers(answers)).toThrow(AnswerError);
  });
});

describe("terraform.tokenPolicies bucket scope", () => {
  const MEDIA_KEY: Answers = {
    extraTokens: "media",
    tokenPolicies:
      "media:bucket:demo-media:Workers R2 Storage Bucket Item Write,media:bucket:eu/demo-archive:Workers R2 Storage Bucket Item Read",
  };

  test("scopes the token to each bucket, in its jurisdiction or default", () => {
    const tokens = file(MEDIA_KEY, "bootstrap/tokens.tf");
    expect(tokens).toMatch(
      /"bucket:demo-media" +=( jsonencode\(\{ "com\.cloudflare\.edge\.r2\.bucket\.\$\{var\.cloudflare_account_id\}_default_demo-media" = "\*" \}\))/,
    );
    expect(tokens).toContain(
      `"bucket:eu/demo-archive" = jsonencode({ "com.cloudflare.edge.r2.bucket.\${var.cloudflare_account_id}_eu_demo-archive" = "*" })`,
    );
    expect(tokens).toMatch(
      /"bucket:demo-media" += \["Workers R2 Storage Bucket Item Write"\]/,
    );
  });

  test("outputs the token's R2 S3 key pair, which write-token-keys writes", () => {
    const outputs = file(MEDIA_KEY, "bootstrap/outputs.tf");
    expect(outputs).toContain('output "api_bucket_credentials" {');
    expect(outputs).toContain('for key in ["media"] : key => {');
    expect(outputs).toContain(
      "secret_access_key = cloudflare_account_token.api[key].value == null ? null : sha256(cloudflare_account_token.api[key].value)",
    );
    const script = file(MEDIA_KEY, "bin/write-token-keys");
    expect(script).toContain(
      'write_key "CLOUDFLARE_$(upper "$job")_ACCESS_KEY_ID" ".api_bucket_credentials.value.$job.access_key_id"',
    );
    expect(script).toContain(
      'has("api_token_values") and has("api_bucket_credentials")',
    );
  });

  test("without a bucket scope nothing about key pairs is written", () => {
    expect(file({}, "bootstrap/outputs.tf")).not.toContain(
      "bucket_credentials",
    );
    expect(file({}, "bin/write-token-keys")).not.toContain(
      'ACCESS_KEY_ID" ".api',
    );
  });

  test("refuses an account group on a bucket", () => {
    expect(() =>
      render({
        extraTokens: "media",
        tokenPolicies: "media:bucket:demo-media:Workers R2 Storage Write",
      }),
    ).toThrow(
      "a bucket scope takes Workers R2 Storage Bucket Item Read or Workers R2 Storage Bucket Item Write",
    );
  });

  test("refuses a bucket name R2 would not take", () => {
    expect(() =>
      checkTerraformAnswers({
        tokenPolicies:
          "media:bucket:Demo_Media:Workers R2 Storage Bucket Item Read",
      }),
    ).toThrow(AnswerError);
  });
});

describe("per-environment Neon names", () => {
  const ADOPTED: Answers = {
    neonProjectName: "dev:legacy project",
    neonDatabaseName: "app,dev:legacy_db",
    neonBranchName: "dev:main",
  };

  test("an adopted dev project keeps its names while prd gets the defaults", () => {
    const dev = file(ADOPTED, "envs/dev/main.tf");
    const prd = file(ADOPTED, "envs/prd/main.tf");
    expect(dev).toMatch(/name += "legacy project"/);
    expect(dev).toMatch(/database_name += "legacy_db"/);
    expect(dev).toMatch(/owner_role += "legacy_db_owner"/);
    expect(dev).toMatch(/branch_name += "main"/);
    expect(prd).toMatch(/name += "demo-prd"/);
    expect(prd).toMatch(/database_name += "app"/);
    expect(prd).toMatch(/branch_name += "prd"/);
  });

  test("a bare database name, as recorded before, still applies everywhere", () => {
    expect(file({ neonDatabaseName: "legacy" }, "envs/prd/main.tf")).toMatch(
      /database_name += "legacy"/,
    );
  });

  test.each([
    [{ neonProjectName: "legacy" }],
    [{ neonDatabaseName: "dev:Legacy" }],
    [{ neonBranchName: "dev:main branch" }],
  ])("the answer patterns refuse %j", (answers) => {
    expect(() => checkTerraformAnswers(answers)).toThrow(AnswerError);
  });

  test("refuses an environment the module has no root for", () => {
    expect(() => render({ neonProjectName: "qa:x" })).toThrow(
      "neonProjectName names qa, which is not one of terraform.environments",
    );
  });
});

describe("storage.directUploads and the storage bucket's CORS", () => {
  const SIBLINGS: Answers = {
    "backend-workers": { environments: "dev" },
    storage: { directUploads: true },
  };
  const UPLOAD_PUT =
    "terraform: storage.directUploads is on, but demo-dev-files in dev has no CORS rule allowing PUT, so browser uploads fail; add --answer terraform.r2Cors=dev:demo-dev-files:PUT:<web origin> (after the entries it already has).";
  const UPLOAD_ETAG =
    "terraform: storage.directUploads is on, but demo-dev-files in dev exposes no ETag, which a browser multipart upload reads to complete; add --answer terraform.r2CorsExposeHeaders=dev:demo-dev-files:ETag.";

  test("warns, naming the answers, when no rule allows PUT or exposes ETag", () => {
    const { warnings } = render({ environments: "dev" }, SIBLINGS);
    expect(warnings).toContain(UPLOAD_PUT);
    expect(warnings).toContain(UPLOAD_ETAG);
  });

  test("warns when PUT and ETag are answered but content-type is not an allowed header", () => {
    const { warnings } = render(
      {
        environments: "dev",
        r2Cors: "dev:demo-dev-files:PUT:https://app.example.com",
        r2CorsExposeHeaders: "dev:demo-dev-files:ETag",
      },
      SIBLINGS,
    );
    expect(warnings).toContain(
      "terraform: storage.directUploads is on, but demo-dev-files in dev allows no content-type request header, so a browser upload of a type like video/mp4 fails its preflight; add --answer terraform.r2CorsHeaders=dev:demo-dev-files:content-type.",
    );
  });

  test("says nothing once the rules are there, or without directUploads", () => {
    const answered = render(
      {
        environments: "dev",
        r2Cors: "dev:demo-dev-files:PUT:https://app.example.com",
        r2CorsExposeHeaders: "dev:demo-dev-files:ETag",
        r2CorsHeaders: "dev:demo-dev-files:Content-Type",
      },
      SIBLINGS,
    );
    expect(answered.warnings.join()).not.toContain("directUploads");
    expect(answered.warnings).not.toContain(UPLOAD_PUT);
    expect(answered.warnings).not.toContain(UPLOAD_ETAG);
    const off = render(
      { environments: "dev" },
      { ...SIBLINGS, storage: { directUploads: false } },
    );
    expect(off.warnings.join()).not.toContain("directUploads");
  });
});
