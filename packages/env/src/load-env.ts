import type { z } from "zod";
import { ConfigError } from "./config-error";

/**
 * Parses `env` against `schema` once, at boot. Reports which keys are wrong
 * and why; never the values themselves, since a misconfigured secret must
 * not appear in a startup log.
 */
export function loadEnv<Schema extends z.ZodType>(
  schema: Schema,
  env: Record<string, string | undefined> = process.env,
): z.infer<Schema> {
  const result = schema.safeParse(env);
  if (result.success) {
    return result.data;
  }
  const issues = result.error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
  throw new ConfigError(`Invalid environment configuration - ${issues}`);
}
