import { CTX_TARGET, type Ctx, type ProjectView } from "@anbase/scaffold";
import { dbMigrationContext } from "../db/migration-env";
import {
  generateSchemaMigration,
  journalTags,
  MIGRATIONS_PATH,
  newestRecorded,
  writeCustomMigration,
} from "../db/migrations";
import { formatInPlace } from "../formatted";
import { DB_SCHEMAS_BARREL, DB_SCHEMAS_DIR } from "../paths";
import { addsPluginSchema } from "./access-answers";
import {
  type OrganizationPlan,
  resolveApiKeys,
  resolveOrganizations,
} from "./answers";
import { runAuthGenerate } from "./auth-cli";
import { sendsInvitations } from "./auth-email-wiring";
import {
  LAYOUT_LOCALE_STEP,
  layoutLacksLocale,
  passLocaleInLayout,
} from "./client-config-source";
import { AUTH_DEFAULTS } from "./defaults";
import { resolveEmailSignIn } from "./email-sign-in";
import { AUTH_CONFIG_PATH, AUTH_MODULE_ID, AUTH_SCHEMA_FILE } from "./files";
import { organizationNoun } from "./invitation-email-source";
import { checkClientMetadataRuntime, runsOnWorkers } from "./mcp-oauth-checks";
import { resolveMcpOAuth } from "./mcp-oauth-plan";
import { enabledMethods } from "./methods";
import {
  type AuthAnswers,
  publishedPrefix,
  recordedAnswers,
} from "./module-answers";
import {
  isMemberUniqueMigration,
  MEMBER_UNIQUE_MIGRATION_NAME,
  memberUniqueMigration,
  ORGANIZATION_TABLES_MIGRATION_NAME,
} from "./organization-files";
import {
  type Retiring,
  retiredFileSteps,
  retireUnusedFiles,
  retiring,
} from "./retired-files";
import { hasRenames } from "./schema-lookup";
import { resolveSchemaNames, type SchemaNames } from "./schema-names";
import {
  checkSchemaRenames,
  recordedOnDisk,
  resolveAuthSchemaNames,
} from "./schema-names-plan";
import { resolveSecurity } from "./security";
import { RATE_LIMIT_STORAGE } from "./sets";

export const AUTH_SCHEMA_PATH = `${DB_SCHEMAS_DIR}/${AUTH_SCHEMA_FILE}.ts`;

export const AUTH_SCHEMA_EXPORT = `export * from "./auth";`;

export function retiringFor(
  project: ProjectView,
  answers: AuthAnswers,
): Retiring {
  const prefix = publishedPrefix(answers);
  const invitations = sendsInvitations(resolveOrganizations(answers));
  return retiring(
    project,
    answers,
    enabledMethods(answers),
    prefix,
    invitations,
  );
}

// Before `apply` records the new answers, the manifest still holds the ones
// the files on disk were rendered with.
export async function retireFilesFor(
  ctx: Ctx,
  answers: AuthAnswers,
): Promise<void> {
  const recorded = recordedAnswers(ctx);
  const recordedPlan = resolveEmailSignIn(recorded, enabledMethods(recorded));
  const prefix = publishedPrefix(answers);
  const recordedOrg = resolveOrganizations(recorded);
  const recordedInvitation = {
    locale: recordedPlan.locale,
    noun: organizationNoun(resolveSchemaNames(recorded)),
    nounAr: recordedOrg?.organizationNounAr ?? AUTH_DEFAULTS.organizationNounAr,
    nameMaxLength:
      recordedOrg?.organizationNameMaxLength ??
      AUTH_DEFAULTS.organizationNameMaxLength,
    darkMode: recordedPlan.darkMode,
    text: recordedPlan.text,
  };
  await retireUnusedFiles(
    ctx,
    retiringFor(ctx, answers),
    prefix,
    recordedPlan,
    recordedInvitation,
  );
}

export async function exportGeneratedSchema(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(DB_SCHEMAS_BARREL))) return;
  const current = await ctx.read(DB_SCHEMAS_BARREL);
  if (current.includes(AUTH_SCHEMA_EXPORT)) return;
  await ctx.write(DB_SCHEMAS_BARREL, `${AUTH_SCHEMA_EXPORT}\n${current}`, {
    overwrite: true,
  });
}

export async function unexportGeneratedSchema(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(DB_SCHEMAS_BARREL))) return;
  const current = await ctx.read(DB_SCHEMAS_BARREL);
  if (!current.includes(AUTH_SCHEMA_EXPORT)) return;
  const kept = current
    .split("\n")
    .filter((line) => line !== AUTH_SCHEMA_EXPORT);
  await ctx.write(DB_SCHEMAS_BARREL, kept.join("\n"), { overwrite: true });
}

export async function generateAuthSchema(ctx: Ctx): Promise<void> {
  await runAuthGenerate(ctx, AUTH_CONFIG_PATH, AUTH_SCHEMA_PATH);
  await formatInPlace(ctx, AUTH_SCHEMA_PATH);
  await exportGeneratedSchema(ctx);
}

async function hasMemberUniqueMigration(
  project: ProjectView,
): Promise<boolean> {
  const tags = await journalTags(project);
  const found = await newestRecorded(
    project,
    tags,
    MEMBER_UNIQUE_MIGRATION_NAME,
    isMemberUniqueMigration,
  );
  return found !== null;
}

/**
 * better-auth's member table has no unique (organization, user) pair
 * (organization.mjs schema), so a custom migration adds it after the
 * migration that creates the table. Written once; never edited after.
 */
export async function syncOrganizationMigrations(
  ctx: Ctx,
  plan: OrganizationPlan | null,
  names: SchemaNames,
): Promise<void> {
  // A render records exec instead of running it, so drizzle-kit never creates
  // the files; `anbase upgrade` runs this on the project after it writes.
  if (plan === null || ctx.target === CTX_TARGET.render) return;
  if (await hasMemberUniqueMigration(ctx)) return;
  const generate = {
    module: AUTH_MODULE_ID,
    configEnv: dbMigrationContext(ctx).configEnv,
  };
  await generateSchemaMigration(ctx, {
    ...generate,
    name: ORGANIZATION_TABLES_MIGRATION_NAME,
  });
  const path = await writeCustomMigration(ctx, {
    ...generate,
    name: MEMBER_UNIQUE_MIGRATION_NAME,
    sql: memberUniqueMigration(names),
  });
  ctx.log.info(
    `auth: wrote the one-membership-per-user index to ${path}; apply it with bun run db:migrate.`,
  );
}

// The schema differs from better-auth's core four tables: the organization and API
// key plugins', the database rate limiter's table, or renamed models and fields.
export function regeneratesSchema(
  answers: AuthAnswers,
  appName: string,
): boolean {
  const organizations = resolveOrganizations(answers) !== null;
  const apiKeys = resolveApiKeys(answers, appName) !== null;
  const rateLimitTable =
    resolveSecurity(answers, enabledMethods(answers)).rateLimitStorage ===
    RATE_LIMIT_STORAGE.database;
  const renamed = hasRenames(resolveAuthSchemaNames(answers, appName));
  const mcpOAuth = resolveMcpOAuth(answers) !== null;
  const access = addsPluginSchema(answers, appName);
  return (
    organizations || apiKeys || rateLimitTable || renamed || mcpOAuth || access
  );
}

export async function planUpgrade(
  project: ProjectView,
  answers: AuthAnswers,
): Promise<string[]> {
  await checkSchemaRenames(project, await recordedOnDisk(project), answers);
  checkClientMetadataRuntime(
    resolveMcpOAuth(answers),
    runsOnWorkers(project.manifest),
  );
  const organizations = resolveOrganizations(answers);
  const steps = await retiredFileSteps(project, retiringFor(project, answers));
  if (await layoutLacksLocale(project)) steps.push(LAYOUT_LOCALE_STEP);
  if (!regeneratesSchema(answers, project.appName)) return steps;
  steps.push(
    `regenerates ${AUTH_SCHEMA_PATH} with better-auth's auth generate`,
  );
  if (organizations !== null && !(await hasMemberUniqueMigration(project))) {
    steps.push(
      "generates the organization tables migration with bun run db:generate",
      `writes the one-membership-per-user index migration to ${MIGRATIONS_PATH}`,
    );
  }
  return steps;
}

// Runs on the project after upgrade wrote the new render, so auth.ts no
// longer spreads a sign-in email file the answers dropped.
export async function applyUpgrade(
  ctx: Ctx,
  answers: AuthAnswers,
): Promise<void> {
  await retireFilesFor(ctx, answers);
  await passLocaleInLayout(ctx);
  if (!regeneratesSchema(answers, ctx.appName)) return;
  await generateAuthSchema(ctx);
  await syncOrganizationMigrations(
    ctx,
    resolveOrganizations(answers),
    resolveAuthSchemaNames(answers, ctx.appName),
  );
}
