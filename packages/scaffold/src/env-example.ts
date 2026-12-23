import { exists, read, write } from "./files";

export interface EnvVar {
  value?: string;
  description?: string;
  required?: boolean;
  secret?: boolean;
}

export interface EnvEntry {
  key: string;
  value: string;
}

export const ENV_COMMENT = "#";
const EXPORT_PREFIX = /^export\s+/;

/**
 * The `KEY=value` a line sets, `export KEY=value` included; null for a blank
 * line, a comment or anything else.
 */
export function envEntry(line: string): EnvEntry | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith(ENV_COMMENT)) return null;
  const eq = trimmed.indexOf("=");
  if (eq === -1) return null;
  const key = trimmed.slice(0, eq).replace(EXPORT_PREFIX, "").trim();
  return { key, value: trimmed.slice(eq + 1) };
}

export interface MergeEnvOptions {
  /** Lines printed at the very top of a fresh file. */
  header?: string;
}

export async function mergeEnv(
  path: string,
  vars: Record<string, EnvVar>,
  opts: MergeEnvOptions = {},
): Promise<void> {
  const existing = (await exists(path))
    ? await read(path)
    : opts.header
      ? `${opts.header}\n\n`
      : "";
  const existingKeys = new Set<string>();

  for (const line of existing.split("\n")) {
    const entry = envEntry(line);
    if (entry) existingKeys.add(entry.key);
  }

  const additions: string[] = [];
  for (const [key, def] of Object.entries(vars)) {
    if (existingKeys.has(key)) continue;
    if (def.description) additions.push(`# ${def.description}`);
    if (def.required) additions.push("# (required)");
    additions.push(`${key}=${def.value ?? ""}`);
    additions.push("");
  }

  if (additions.length === 0) return;

  let next = existing;
  if (next.length > 0 && !next.endsWith("\n")) next += "\n";
  if (next.length > 0 && !next.endsWith("\n\n")) next += "\n";
  next += `${additions.join("\n")}\n`;

  await write(path, next, { overwrite: true });
}

/**
 * Comment out the lines for the given keys in `.env.example`. The keys (and
 * any preceding comment/description lines tied to them) are prefixed with
 * `#` rather than deleted, so a user reading the file later still sees what
 * was there. If the file doesn't exist or none of the keys match, this is
 * a no-op.
 *
 * Used by module.revert() to "remove" env vars without losing the user's
 * actual values - the user can uncomment to re-enable.
 */
export async function commentEnvKeys(
  path: string,
  keys: readonly string[],
): Promise<void> {
  if (!(await exists(path))) return;
  if (keys.length === 0) return;
  const keySet = new Set(keys);
  const lines = (await read(path)).split("\n");
  let changed = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const entry = envEntry(line);
    if (!entry || !keySet.has(entry.key)) continue;
    lines[i] = `# ${line}`;
    changed = true;
  }

  if (!changed) return;
  await write(path, lines.join("\n"), { overwrite: true });
}
