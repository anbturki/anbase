import type { RenderedParts } from "../adapter";
import { ROOT_DIRS } from "../constants";
import { attr, block, comment, expr, hclFile, sections } from "../hcl";
import {
  guardedModuleDir,
  moduleVersionsFile,
  output,
  type TreeFiles,
  variable,
} from "../parts";
import { valueIn } from "../per-environment";
import type { TerraformSettings } from "../settings";

export const NEON_PARTS = ["neon", "app-role"] as const;
export type NeonPart = (typeof NEON_PARTS)[number];

export const NEON_PART = {
  neon: "neon",
  appRole: "app-role",
} as const satisfies Record<string, NeonPart>;

/** The Terraform providers each part needs. */
export const NEON_PROVIDER_NAMES = {
  neon: "neon",
  postgresql: "postgresql",
  random: "random",
} as const;

export const PART_PROVIDERS: Readonly<Record<NeonPart, readonly string[]>> = {
  neon: [NEON_PROVIDER_NAMES.neon],
  [NEON_PART.appRole]: [
    NEON_PROVIDER_NAMES.postgresql,
    NEON_PROVIDER_NAMES.random,
  ],
};

/** The module call each part's resources live under. */
export const PART_MODULES: Readonly<Record<NeonPart, string>> = {
  neon: "neon",
  [NEON_PART.appRole]: "postgres",
};

// Alphanumeric only, so the password needs no escaping in a connection URL.
const PASSWORD_LENGTH = 40;

export function isNeonPart(value: string): value is NeonPart {
  return NEON_PARTS.some((part) => part === value);
}

export function neonModuleDir(
  settings: TerraformSettings,
  environment: string,
): string {
  return guardedModuleDir(
    `${ROOT_DIRS.modules}/${PART_MODULES.neon}`,
    valueIn(settings.preventDestroy, environment),
  );
}

export function postgresModuleDir(): string {
  return `${ROOT_DIRS.modules}/${PART_MODULES[NEON_PART.appRole]}`;
}

function neonModule(
  settings: TerraformSettings,
  dir: string,
  preventDestroy: boolean,
): TreeFiles {
  const optional = { optional: true } as const;
  const variables = [
    variable("name", "Neon project name.", "string"),
    variable(
      "org_id",
      "Neon organization that owns the project; null for the API key's own account.",
      "string",
      optional,
    ),
    variable(
      "region_id",
      "Neon region; null for Neon's default.",
      "string",
      optional,
    ),
    variable("pg_version", "Postgres major version.", "number"),
    variable("branch_name", "Name of the default branch.", "string"),
    variable(
      "database_name",
      "Database created on the default branch.",
      "string",
    ),
    variable(
      "owner_role",
      "Role that owns database_name; migrations run as it.",
      "string",
    ),
    variable(
      "history_retention_seconds",
      "Point-in-time restore window; null for Neon's default.",
      "number",
      optional,
    ),
    variable(
      "autoscaling_min_cu",
      "Lower autoscaling limit in compute units; null for Neon's default.",
      "number",
      optional,
    ),
    variable(
      "autoscaling_max_cu",
      "Upper autoscaling limit in compute units; null for Neon's default.",
      "number",
      optional,
    ),
  ];
  const project = block(
    "resource",
    ["neon_project", "this"],
    sections(
      [
        attr("name", expr("var.name")),
        attr("org_id", expr("var.org_id")),
        attr("region_id", expr("var.region_id")),
        attr("pg_version", expr("var.pg_version")),
      ],
      [
        attr(
          "history_retention_seconds",
          expr("var.history_retention_seconds"),
        ),
      ],
      [
        attr("autoscaling_limit_min_cu", expr("var.autoscaling_min_cu")),
        attr("autoscaling_limit_max_cu", expr("var.autoscaling_max_cu")),
      ],
      [
        block(
          "branch",
          [],
          [
            attr("name", expr("var.branch_name")),
            attr("database_name", expr("var.database_name")),
            attr("role_name", expr("var.owner_role")),
          ],
        ),
      ],
      [
        block(
          "primary_compute",
          [],
          [
            attr("autoscaling_limit_min_cu", expr("var.autoscaling_min_cu")),
            attr("autoscaling_limit_max_cu", expr("var.autoscaling_max_cu")),
          ],
        ),
      ],
      preventDestroy
        ? [
            comment(
              "org_id, region_id, pg_version and branch force replacement, which would drop the database.",
            ),
            block("lifecycle", [], [attr("prevent_destroy", true)]),
          ]
        : [],
    ),
  );
  const outputs = [
    output("project_id", "neon_project.this.id"),
    output("default_branch_id", "neon_project.this.default_branch_id"),
    output("database_host", "neon_project.this.database_host"),
    output("database_name", "neon_project.this.database_name"),
    output("database_user", "neon_project.this.database_user"),
    output("database_password", "neon_project.this.database_password", true),
    output("connection_uri", "neon_project.this.connection_uri", true),
  ];
  return new Map([
    [`${dir}/versions.tf`, moduleVersionsFile(settings, PART_PROVIDERS.neon)],
    [`${dir}/variables.tf`, hclFile(variables)],
    [`${dir}/main.tf`, hclFile([project])],
    [`${dir}/outputs.tf`, hclFile(outputs)],
  ]);
}

function postgresModule(settings: TerraformSettings): TreeFiles {
  const dir = postgresModuleDir();
  const variables = [
    variable("role_name", "Role the application connects as.", "string"),
    block(
      "variable",
      ["password_length"],
      [
        attr("description", "Length of the generated password."),
        attr("type", expr("number")),
        attr("default", PASSWORD_LENGTH),
      ],
    ),
  ];
  const main = [
    comment(
      "Alphanumeric only, so the password needs no escaping in a connection URL.",
    ),
    block(
      "resource",
      ["random_password", "this"],
      [attr("length", expr("var.password_length")), attr("special", false)],
    ),
    comment(
      "Created with SQL rather than neon_role: roles made through Neon's API join neon_superuser (BYPASSRLS).",
    ),
    comment("Grants come from the database migrations, not from Terraform."),
    block(
      "resource",
      ["postgresql_role", "this"],
      [
        attr("name", expr("var.role_name")),
        attr("login", true),
        attr("password", expr("random_password.this.result")),
      ],
    ),
  ];
  const outputs = [
    output("role_name", "postgresql_role.this.name"),
    output("role_password", "random_password.this.result", true),
  ];
  return new Map([
    [
      `${dir}/versions.tf`,
      moduleVersionsFile(settings, PART_PROVIDERS[NEON_PART.appRole]),
    ],
    [`${dir}/variables.tf`, hclFile(variables)],
    [`${dir}/main.tf`, hclFile(main)],
    [`${dir}/outputs.tf`, hclFile(outputs)],
  ]);
}

/** Every module some root sources, once each. */
export function neonModules(
  settings: TerraformSettings,
  rendered: RenderedParts,
): TreeFiles {
  const files: TreeFiles = new Map();
  for (const [environment, parts] of rendered) {
    if (parts.has(NEON_PART.neon)) {
      const protect = valueIn(settings.preventDestroy, environment);
      const dir = neonModuleDir(settings, environment);
      for (const [path, content] of neonModule(settings, dir, protect)) {
        files.set(path, content);
      }
    }
    if (parts.has(NEON_PART.appRole)) {
      for (const [path, content] of postgresModule(settings)) {
        files.set(path, content);
      }
    }
  }
  return files;
}
