import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import {
  createRateLimitTable,
  type RateLimitTableOptions,
} from "../src/rate-limit-table";

export async function rateLimitTableDdl(
  options: RateLimitTableOptions = {},
): Promise<string[]> {
  const table = createRateLimitTable(options);
  return generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson({ table }),
  );
}
