import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = join(SCRIPT_DIR, "..", "content", "docs");

/**
 * Generated content must never drift from the skills it's generated from -
 * this hashes the tree before and after a regeneration pass and fails if
 * they differ, so a skill edited without re-running `docs:generate` is
 * caught instead of silently shipping stale docs.
 */
async function hashTree(dir: string): Promise<string> {
  const hash = createHash("sha256");
  const entries = await readdir(dir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();

  for (const name of files) {
    hash.update(name);
    hash.update(await readFile(join(dir, name)));
  }

  const dirs = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const name of dirs) {
    hash.update(name);
    hash.update(await hashTree(join(dir, name)));
  }

  return hash.digest("hex");
}

const before = await hashTree(CONTENT_DIR);

const generate = spawnSync(
  "bun",
  ["run", join(SCRIPT_DIR, "generate-docs.ts")],
  {
    stdio: "inherit",
  },
);
if (generate.status !== 0) {
  console.error("docs:generate itself failed - see output above");
  process.exit(generate.status ?? 1);
}

const after = await hashTree(CONTENT_DIR);

if (before !== after) {
  console.error(
    "content/docs/ is out of date - a skill changed without regenerating. Run `bun run docs:generate` and commit the result.",
  );
  process.exit(1);
}

console.log("content/docs/ matches the skills it's generated from.");
