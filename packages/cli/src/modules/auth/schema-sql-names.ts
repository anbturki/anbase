import { columnNameOf, tableNameOf } from "./schema-lookup";
import { AUTH_MODEL, MEMBER_UNIQUE_FIELDS } from "./schema-models";
import type { SchemaNames } from "./schema-names";

const UNIQUE_INDEX_SUFFIX = "uidx";

/** The member table and the two columns one membership is unique on. */
export interface MemberUniqueColumns {
  readonly table: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly index: string;
}

// Named as better-auth names a unique index (@better-auth/core
// db/database-index.mjs getDatabaseIndexName): <table>_<columns>_uidx.
export function memberUniqueColumns(names: SchemaNames): MemberUniqueColumns {
  const table = tableNameOf(names, AUTH_MODEL.member);
  const organizationId = columnNameOf(
    names,
    AUTH_MODEL.member,
    MEMBER_UNIQUE_FIELDS.organizationId,
  );
  const userId = columnNameOf(
    names,
    AUTH_MODEL.member,
    MEMBER_UNIQUE_FIELDS.userId,
  );
  const index = `${table}_${organizationId}_${userId}_${UNIQUE_INDEX_SUFFIX}`;
  return { table, organizationId, userId, index };
}

export function memberUniqueIndexName(names: SchemaNames): string {
  return memberUniqueColumns(names).index;
}
