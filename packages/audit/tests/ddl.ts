import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { type AuditTableOptions, createAuditTable } from "../src/audit-table";

export async function auditTableDdl(
  options: AuditTableOptions = {},
): Promise<string[]> {
  const table = createAuditTable(options);
  return generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson({ table }),
  );
}
