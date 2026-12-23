import { DB_DEFAULTS } from "../../db";
import type { ProviderSpecs } from "../adapter";
import { attr, block, comment, expr, type HclItem } from "../hcl";
import {
  IMPORT_ANSWERS,
  type ImportTarget,
  noId,
  requiredId,
} from "../imports";
import { regionFor } from "../naming";
import {
  mergeParts,
  moduleCall,
  moduleSource,
  NO_PARTS,
  output,
  type RootParts,
} from "../parts";
import { valueIn } from "../per-environment";
import type { EnvironmentPlan, TerraformPlan } from "../plan";
import type { TerraformSettings } from "../settings";
import type {
  DatabaseAdapter,
  DatabaseOrigin,
  DatabaseRoot,
} from "./database-port";
import {
  isNeonPart,
  NEON_PART,
  NEON_PARTS,
  NEON_PROVIDER_NAMES,
  type NeonPart,
  neonModuleDir,
  neonModules,
  PART_MODULES,
  PART_PROVIDERS,
  postgresModuleDir,
} from "./neon-modules";

// The versions an applied reference tree was planned and applied with.
// kislerdm/neon is archived and trusted only at the exact version its
// exception covers, so it is pinned rather than allowed to move.
const NEON_PROVIDERS: ProviderSpecs = {
  [NEON_PROVIDER_NAMES.neon]: { source: "kislerdm/neon", version: "= 0.18.0" },
  [NEON_PROVIDER_NAMES.postgresql]: {
    source: "cyrilgdn/postgresql",
    version: "~> 1.27.0",
  },
  [NEON_PROVIDER_NAMES.random]: {
    source: "hashicorp/random",
    version: "~> 3.9.1",
  },
};

/** The keys-dir file, and the variable the neon provider reads, holding the Neon API key. */
export const NEON_API_KEY = "NEON_API_KEY";

/** The owner connection's output, which migration jobs read. */
export const OWNER_DATABASE_URL_OUTPUT = "owner_database_url";

const NEON_DEFAULTS = {
  /** Seconds the postgresql provider waits for Neon to wake a suspended compute. */
  connectTimeout: 15,
  ownerRoleSuffix: "_owner",
} as const;

// Neon accepts only TLS connections (neon.com/docs/connect/connect-securely).
const SSL_MODE = "require";
const POSTGRES_SCHEME = "postgres";
// "Neon uses the default Postgres port, 5432" (neon.com/docs/connect/connect-from-any-app).
// Written out rather than left to the pooler's default: Hyperdrive returns
// the port it stored, so a config without it plans a change on every run.
const NEON_PORT = 5432;

function neonCall(
  settings: TerraformSettings,
  plan: TerraformPlan,
  environment: string,
) {
  const compute = valueIn(settings.neonComputeUnits, environment);
  const database =
    valueIn(settings.neonDatabaseName, environment) ??
    plan.database ??
    DB_DEFAULTS.database;
  const project =
    valueIn(settings.neonProjectName, environment) ??
    `${settings.namePrefix}-${environment}`;
  return moduleCall(
    PART_MODULES.neon,
    moduleSource(settings, neonModuleDir(settings, environment)),
    undefined,
    [
      attr("name", project),
      attr("org_id", settings.neonOrgId),
      attr("region_id", regionFor(settings, NEON_PART.neon, environment)),
      attr("pg_version", valueIn(settings.postgresVersion, environment)),
      attr(
        "branch_name",
        valueIn(settings.neonBranchName, environment) ?? environment,
      ),
      attr("database_name", database),
      attr(
        "owner_role",
        settings.neonOwnerRole ?? `${database}${NEON_DEFAULTS.ownerRoleSuffix}`,
      ),
      attr(
        "history_retention_seconds",
        valueIn(settings.neonHistoryRetentionSeconds, environment),
      ),
      attr("autoscaling_min_cu", compute?.min),
      attr("autoscaling_max_cu", compute?.max),
    ],
  );
}

const NEON_PROVIDER: RootParts = {
  ...NO_PARTS,
  providers: PART_PROVIDERS.neon,
  providerBlocks: [
    comment(`Reads ${NEON_API_KEY}, which bin/tf exports from the keys dir.`),
    block("provider", [NEON_PROVIDER_NAMES.neon], []),
  ],
};

const POSTGRES_PROVIDER_BLOCK: readonly HclItem[] = [
  comment("Neon's owner role is not a real superuser, so superuser = false."),
  block(
    "provider",
    [NEON_PROVIDER_NAMES.postgresql],
    [
      attr("host", expr("module.neon.database_host")),
      attr("database", expr("module.neon.database_name")),
      attr("username", expr("module.neon.database_user")),
      attr("password", expr("module.neon.database_password")),
      attr("sslmode", SSL_MODE),
      attr("superuser", false),
      attr("connect_timeout", NEON_DEFAULTS.connectTimeout),
    ],
  ),
];

// Without the Neon project in the root there is no server to configure the
// postgresql provider against; the role goes with the project.
function appRoleProvider(withNeon: boolean): RootParts {
  return {
    ...NO_PARTS,
    providers: PART_PROVIDERS[NEON_PART.appRole],
    providerBlocks: withNeon ? POSTGRES_PROVIDER_BLOCK : [],
  };
}

const APP_DATABASE_URL = `"postgresql://\${module.postgres.role_name}:\${module.postgres.role_password}@\${module.neon.database_host}/\${module.neon.database_name}?sslmode=${SSL_MODE}"`;

function neonParts(
  settings: TerraformSettings,
  plan: TerraformPlan,
  environment: string,
): RootParts {
  return {
    ...NEON_PROVIDER,
    main: [neonCall(settings, plan, environment)],
    outputs: [
      output("neon_project_id", "module.neon.project_id"),
      comment(
        "The owner connection: run migrations as this role, since the grants' default privileges belong to it.",
      ),
      output(OWNER_DATABASE_URL_OUTPUT, "module.neon.connection_uri", true),
    ],
  };
}

function appRoleParts(settings: TerraformSettings, role: string): RootParts {
  return {
    ...appRoleProvider(true),
    main: [
      moduleCall(
        PART_MODULES[NEON_PART.appRole],
        moduleSource(settings, postgresModuleDir()),
        undefined,
        [attr("role_name", role)],
      ),
    ],
    outputs: [output("app_database_url", APP_DATABASE_URL, true)],
  };
}

const OWNER_LOGIN = {
  user: "module.neon.database_user",
  password: "module.neon.database_password",
  asOwner: true,
} as const;

const APP_ROLE_LOGIN = {
  user: "module.postgres.role_name",
  password: "module.postgres.role_password",
  asOwner: false,
} as const;

function origin(
  login: typeof OWNER_LOGIN | typeof APP_ROLE_LOGIN,
): DatabaseOrigin {
  return {
    scheme: POSTGRES_SCHEME,
    host: "module.neon.database_host",
    port: NEON_PORT,
    database: "module.neon.database_name",
    ...login,
  };
}

function environmentRoot(
  settings: TerraformSettings,
  plan: TerraformPlan,
  environment: EnvironmentPlan,
): DatabaseRoot {
  const role = plan.appRole;
  const neon = neonParts(settings, plan, environment.environment);
  if (role === undefined) {
    return {
      parts: neon,
      rendered: [NEON_PART.neon],
      origin: origin(OWNER_LOGIN),
      warnings: [],
    };
  }
  return {
    parts: mergeParts(neon, appRoleParts(settings, role)),
    rendered: [NEON_PART.neon, NEON_PART.appRole],
    origin: origin(APP_ROLE_LOGIN),
    warnings: [],
  };
}

function retained(
  _settings: TerraformSettings,
  _environment: EnvironmentPlan,
  part: string,
  rendered: ReadonlySet<string>,
): RootParts {
  if (!isNeonPart(part)) return NO_PARTS;
  const kept: Record<NeonPart, RootParts> = {
    neon: NEON_PROVIDER,
    [NEON_PART.appRole]: appRoleProvider(rendered.has(NEON_PART.neon)),
  };
  return kept[part];
}

const TF_ENVIRONMENT = `if has_key ${NEON_API_KEY}; then
  ${NEON_API_KEY}="$(key ${NEON_API_KEY})"
  export ${NEON_API_KEY}
fi`;

// Import ids: neon_project takes the project id (kislerdm/neon v0.18.0
// docs/resources/project.md), postgresql_role the role name
// (cyrilgdn/postgresql v1.27.0 website/docs/r/postgresql_role.html.markdown).
function importTarget(
  plan: TerraformPlan,
  environment: EnvironmentPlan,
  part: string,
  id: string | undefined,
): ImportTarget {
  const entry = `${environment.environment}:${part}`;
  if (part === NEON_PART.neon) {
    return {
      to: `module.${PART_MODULES.neon}.neon_project.this`,
      id: requiredId(IMPORT_ANSWERS.root, entry, id, "Neon project id"),
    };
  }
  noId(IMPORT_ANSWERS.root, entry, id);
  return {
    to: `module.${PART_MODULES[NEON_PART.appRole]}.postgresql_role.this`,
    id: plan.appRole ?? "",
  };
}

export const neonDatabase: DatabaseAdapter = {
  summary:
    "a Neon project per environment and, with an app role, the role created through SQL",
  parts: NEON_PARTS,
  providers: NEON_PROVIDERS,
  regionTargets: { [NEON_PART.neon]: undefined },
  moduleOf: (part) => (isNeonPart(part) ? PART_MODULES[part] : part),
  retained,
  // The role lives inside the project: without the project in the root there
  // is no server to drop it on, and it goes with the project anyway.
  destroyable: (part, rendered) =>
    part !== NEON_PART.appRole || rendered.has(NEON_PART.neon),
  tfEnvironment: () => [TF_ENVIRONMENT],
  importTarget,
  environmentRoot,
  modules: neonModules,
};
