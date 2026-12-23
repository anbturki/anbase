import { partBase, type RenderedParts } from "../adapter";
import { CLOUDFLARE_PROVIDER } from "../cloudflare-account";
import { ROOT_DIRS } from "../constants";
import { attr, block, comment, expr, hclFile, obj, sections } from "../hcl";
import {
  guardedModuleDir,
  moduleVersionsFile,
  output,
  type TreeFiles,
  variable,
} from "../parts";
import { valueIn } from "../per-environment";
import type { TerraformSettings } from "../settings";
import { bucketOfPart, storageHasRules } from "./cloudflare-buckets";
import { CLOUDFLARE_PART, type CloudflarePart } from "./cloudflare-tokens";

/** The account input every Cloudflare child module takes. */
export const ACCOUNT_ID_INPUT = variable(
  "account_id",
  "Cloudflare account that holds the project.",
  "string",
);

/** The module input holding the shells, by Worker name. */
export const WORKERS_INPUT = "workers";

const WORKERS_TYPE = `map(object({
    tags = optional(set(string))
    observability = object({
      enabled            = bool
      head_sampling_rate = optional(number)
    })
  }))`;

/** Where a part's child module lives, relative to the Terraform directory. */
export function moduleDir(
  settings: TerraformSettings,
  part: CloudflarePart,
  environment: string,
): string {
  const base = `${ROOT_DIRS.modules}/${part}`;
  if (part !== CLOUDFLARE_PART.r2) return base;
  return guardedModuleDir(base, valueIn(settings.preventDestroy, environment));
}

function versions(settings: TerraformSettings): string {
  return moduleVersionsFile(settings, [CLOUDFLARE_PROVIDER]);
}

function workersModule(settings: TerraformSettings, dir: string): TreeFiles {
  const worker = block(
    "resource",
    ["cloudflare_worker", "this"],
    sections(
      [attr("for_each", expr(`var.${WORKERS_INPUT}`))],
      [
        attr("account_id", expr("var.account_id")),
        attr("name", expr("each.key")),
        attr("tags", expr("each.value.tags")),
      ],
      [
        attr(
          "observability",
          obj([
            attr("enabled", expr("each.value.observability.enabled")),
            attr(
              "head_sampling_rate",
              expr("each.value.observability.head_sampling_rate"),
            ),
          ]),
        ),
      ],
    ),
  );
  return new Map([
    [`${dir}/versions.tf`, versions(settings)],
    [
      `${dir}/variables.tf`,
      hclFile([
        ACCOUNT_ID_INPUT,
        variable(
          WORKERS_INPUT,
          "Worker shells by name; wrangler deploys their code, versions and deployments. tags and observability match what a deploy writes, so a plan after a deploy is a no-op.",
          WORKERS_TYPE,
        ),
      ]),
    ],
    [
      `${dir}/main.tf`,
      hclFile([
        comment(
          "Shell only: code, versions and deployments ship with wrangler.",
        ),
        worker,
      ]),
    ],
    [
      `${dir}/outputs.tf`,
      hclFile([
        output("names", "[for worker in cloudflare_worker.this : worker.name]"),
      ]),
    ],
  ]);
}

function hyperdriveModule(settings: TerraformSettings, dir: string): TreeFiles {
  const config = block(
    "resource",
    ["cloudflare_hyperdrive_config", "this"],
    sections(
      [
        attr("account_id", expr("var.account_id")),
        attr("name", expr("var.name")),
      ],
      [
        attr(
          "origin",
          obj([
            attr("scheme", expr("var.scheme")),
            attr("host", expr("var.host")),
            attr("port", expr("var.port")),
            attr("database", expr("var.database")),
            attr("user", expr("var.user")),
            attr("password", expr("var.password")),
          ]),
        ),
      ],
      [attr("caching", obj([attr("disabled", expr("var.caching_disabled"))]))],
    ),
  );
  return new Map([
    [`${dir}/versions.tf`, versions(settings)],
    [
      `${dir}/variables.tf`,
      hclFile([
        ACCOUNT_ID_INPUT,
        variable("name", "Hyperdrive configuration name.", "string"),
        variable("scheme", "Origin database scheme.", "string"),
        variable("host", "Origin database host.", "string"),
        variable(
          "port",
          "Origin database port; null for the scheme's default.",
          "number",
          { optional: true },
        ),
        variable("database", "Origin database name.", "string"),
        variable("user", "Role Hyperdrive connects as.", "string"),
        variable("password", "Password of user.", "string", {
          sensitive: true,
        }),
        variable(
          "caching_disabled",
          "Turn off Hyperdrive's query cache.",
          "bool",
        ),
      ]),
    ],
    [`${dir}/main.tf`, hclFile([config])],
    [
      `${dir}/outputs.tf`,
      hclFile([output("id", "cloudflare_hyperdrive_config.this.id")]),
    ],
  ]);
}

function r2Module(
  settings: TerraformSettings,
  dir: string,
  preventDestroy: boolean,
): TreeFiles {
  const optional = { optional: true } as const;
  const bucket = block(
    "resource",
    ["cloudflare_r2_bucket", "this"],
    sections(
      [
        attr("account_id", expr("var.account_id")),
        attr("name", expr("var.name")),
        attr("location", expr("var.location")),
        attr("jurisdiction", expr("var.jurisdiction")),
      ],
      preventDestroy
        ? [block("lifecycle", [], [attr("prevent_destroy", true)])]
        : [],
    ),
  );
  return new Map([
    [`${dir}/versions.tf`, versions(settings)],
    [
      `${dir}/variables.tf`,
      hclFile([
        ACCOUNT_ID_INPUT,
        variable("name", "Bucket name.", "string"),
        variable(
          "location",
          "Location hint; null lets R2 choose.",
          "string",
          optional,
        ),
        variable(
          "jurisdiction",
          "Jurisdiction the objects stay in; null for R2's default.",
          "string",
          optional,
        ),
      ]),
    ],
    [`${dir}/main.tf`, hclFile([bucket])],
    [
      `${dir}/outputs.tf`,
      hclFile([output("name", "cloudflare_r2_bucket.this.name")]),
    ],
  ]);
}

function partModule(
  settings: TerraformSettings,
  part: CloudflarePart,
  environment: string,
): TreeFiles {
  const dir = moduleDir(settings, part, environment);
  switch (part) {
    case CLOUDFLARE_PART.workers:
      return workersModule(settings, dir);
    case CLOUDFLARE_PART.hyperdrive:
      return hyperdriveModule(settings, dir);
    case CLOUDFLARE_PART.r2:
      return r2Module(
        settings,
        dir,
        valueIn(settings.preventDestroy, environment),
      );
  }
}

/** Every module some root sources, once each. */
export function cloudflareModules(
  settings: TerraformSettings,
  rendered: RenderedParts,
  isPart: (value: string) => value is CloudflarePart,
): TreeFiles {
  const files: TreeFiles = new Map();
  for (const [environment, parts] of rendered) {
    for (const id of parts) {
      const part = partBase(id);
      if (!isPart(part) || bucketOfPart(id) !== undefined) continue;
      const viaBucketModule =
        part === CLOUDFLARE_PART.r2 && storageHasRules(settings, environment);
      if (viaBucketModule) continue;
      for (const [path, content] of partModule(settings, part, environment)) {
        files.set(path, content);
      }
    }
  }
  return files;
}
