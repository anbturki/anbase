import type { ProjectView } from "@anbase/scaffold";
import type { RenderCheck } from "../../answers";
import { recordedAnswersOnDisk } from "../recorded-on-disk";
import { resolveApiKeys, resolveOrganizations } from "./answers";
import { AUTH_MODULE_ID } from "./files";
import { resolveMcpOAuth } from "./mcp-oauth-plan";
import { enabledMethods } from "./methods";
import type { AuthAnswers } from "./module-answers";
import type { SchemaFeatures } from "./schema-features";
import { checkMigratedSchema } from "./schema-migrated-check";
import {
  resolveSchemaNames,
  type SchemaNameAnswers,
  type SchemaNames,
} from "./schema-names";
import { checkSchemaNames } from "./schema-names-check";
import { resolveSecurity } from "./security";
import { RATE_LIMIT_STORAGE } from "./sets";

export function schemaFeatures(
  answers: AuthAnswers,
  appName: string,
): SchemaFeatures {
  const organizations = resolveOrganizations(answers);
  const apiKeys = resolveApiKeys(answers, appName);
  const security = resolveSecurity(answers, enabledMethods(answers));
  return {
    organizations: organizations !== null,
    apiKeys: apiKeys !== null,
    rateLimitTable: security.rateLimitStorage === RATE_LIMIT_STORAGE.database,
    personalOrganizations: organizations?.personalOrgOnSignUp === true,
    organizationKeys: apiKeys?.orgScoped === true,
    mcpOAuth: resolveMcpOAuth(answers) !== null,
  };
}

/** The model and field names, checked against what the answers generate. */
export function resolveAuthSchemaNames(
  answers: AuthAnswers,
  appName: string,
): SchemaNames {
  const names = resolveSchemaNames(answers);
  checkSchemaNames(names, schemaFeatures(answers, appName));
  return names;
}

/** Refuses a schema change drizzle-kit cannot apply unattended to what it has migrated. */
export async function checkSchemaRenames(
  project: ProjectView,
  from: SchemaNameAnswers,
  to: AuthAnswers,
): Promise<void> {
  await checkMigratedSchema(project, {
    from: resolveSchemaNames(from),
    to: resolveAuthSchemaNames(to, project.appName),
    features: schemaFeatures(to, project.appName),
  });
}

/** `anbase add` and `remove`: refuses before any module writes. */
export async function checkAuthRender({
  before,
  after,
}: RenderCheck): Promise<void> {
  const to = after.manifest.modules[AUTH_MODULE_ID]?.answers;
  if (to === undefined) return;
  const from = before.manifest.modules[AUTH_MODULE_ID]?.answers ?? {};
  await checkSchemaRenames(after, from, to);
}

function stringOr(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** The auth naming answers the files on disk were rendered with. */
export async function recordedOnDisk(
  project: ProjectView,
): Promise<SchemaNameAnswers> {
  const answers = await recordedAnswersOnDisk(project, AUTH_MODULE_ID);
  if (answers === undefined) return {};
  return {
    modelNames: stringOr(answers.modelNames),
    fieldNames: stringOr(answers.fieldNames),
    tableNamePrefix: stringOr(answers.tableNamePrefix),
    additionalFields: stringOr(answers.additionalFields),
  };
}
