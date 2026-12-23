import { stat } from "node:fs/promises";

/**
 * Imports `path` again whenever the file changes (its mtime, ctime or size):
 * a long-lived process (`anbase mcp`) would otherwise keep the copy Bun
 * loaded first. Each change loads one more copy of the file that stays in
 * memory for the process's life, and only this file is reloaded: the files
 * it imports stay cached until the process restarts.
 */
export async function importFresh(path: string): Promise<unknown> {
  const { mtimeMs, ctimeMs, size } = await stat(path);
  return await import(`${path}?v=${mtimeMs}-${ctimeMs}-${size}`);
}
