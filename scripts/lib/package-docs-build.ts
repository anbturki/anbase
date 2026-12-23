import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  PACKAGE_DOCS_DIR,
  PACKAGE_DOCS_FILES,
  renderPackageDocs,
} from "../../docs/mcp-server/src/package-docs";

const SKILL_PREFIX = "anbase-";
const SKILL_FILE = "SKILL.md";

export const PACKAGE_SKILLS_DIR = join(
  import.meta.dir,
  "..",
  "..",
  "plugins",
  "anbase-kit",
  "skills",
);

export type DocsBuildResult =
  | { written: true; files: string[] }
  | { written: false; skillPath: string };

function stringField(manifest: Record<string, unknown>, key: string): string {
  const value = manifest[key];
  if (typeof value !== "string" || value === "") {
    throw new Error(`package.json has no "${key}"`);
  }
  return value;
}

async function readManifest(
  packageDir: string,
): Promise<Record<string, unknown>> {
  return Bun.file(join(packageDir, "package.json")).json();
}

/** The skill a package's docs come from: `anbase-<name without scope>/SKILL.md`. */
export function skillPathFor(packageName: string, skillsDir: string): string {
  const shortName = packageName.slice(packageName.indexOf("/") + 1);
  return join(skillsDir, `${SKILL_PREFIX}${shortName}`, SKILL_FILE);
}

/** Writes `dist/docs/` from the package's skill; writes nothing when it has none. */
export async function writePackageDocs(
  packageDir: string,
  skillsDir: string = PACKAGE_SKILLS_DIR,
): Promise<DocsBuildResult> {
  const manifest = await readManifest(packageDir);
  const name = stringField(manifest, "name");
  const skillPath = skillPathFor(name, skillsDir);
  const skill = Bun.file(skillPath);
  if (!(await skill.exists())) return { written: false, skillPath };

  const files = renderPackageDocs({
    name,
    version: stringField(manifest, "version"),
    description: stringField(manifest, "description"),
    skill: await skill.text(),
  });
  const docsDir = join(packageDir, PACKAGE_DOCS_DIR);
  mkdirSync(docsDir, { recursive: true });
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(join(docsDir, file), content);
  }
  return { written: true, files: Object.keys(files) };
}

/** Every file the docs format defines that the package's `dist/docs/` lacks. */
export function missingPackageDocs(packageDir: string): string[] {
  return Object.values(PACKAGE_DOCS_FILES)
    .map((file) => join(PACKAGE_DOCS_DIR, file))
    .filter((path) => !existsSync(join(packageDir, path)));
}
