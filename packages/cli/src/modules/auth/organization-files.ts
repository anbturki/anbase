import { CLIENT_DIR } from "../paths";
import type { SchemaNames } from "./schema-names";
import { memberUniqueColumns } from "./schema-sql-names";

export const AUTH_ORGANIZATION_FILE = {
  file: "auth-organization",
  exported: "organizationPlugins",
} as const;

export const ORGANIZATION_GUARD_FILE = {
  file: "organization-guard",
  exported: "organizationGuard",
} as const;

export const INVITATION_ACTIONS_PATH = `${CLIENT_DIR}/src/components/auth/invitation-actions.tsx`;

export const MEMBER_UNIQUE_MIGRATION_NAME = "auth_member_unique";
export const ORGANIZATION_TABLES_MIGRATION_NAME = "auth_organizations";

// The first line names what the migration is, so a later run recognises it.
export const MEMBER_UNIQUE_HEADER =
  "-- anbase auth: one membership per (organization, user)";

export function memberUniqueMigration(names: SchemaNames): string {
  const member = memberUniqueColumns(names);
  return `${MEMBER_UNIQUE_HEADER}
CREATE UNIQUE INDEX IF NOT EXISTS "${member.index}" ON "${member.table}" ("${member.organizationId}", "${member.userId}");
`;
}

export function isMemberUniqueMigration(sql: string): true | null {
  return sql.startsWith(MEMBER_UNIQUE_HEADER) ? true : null;
}
