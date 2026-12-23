import { existsSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// Runs generated files under Bun against this repo's own package sources,
// linked into a temp node_modules, so the CLI package declares none of their
// dependencies.
const PACKAGES = resolve(import.meta.dir, "../../..");

const WORKSPACE_SOURCES = ["db", "elysia", "env", "logger", "storage"] as const;

/** Third-party packages the generated files import, and the package that installs each. */
const LINKED = { zod: "env", "drizzle-orm": "db" } as const;

const CONFIG = `export const config = {
  database: { url: process.env.DATABASE_URL },
  log: { level: "info" as const },
  server: { port: 0 },
};
`;

async function linkDependencies(harness: string): Promise<void> {
  const nodeModules = join(harness, "node_modules");
  for (const name of WORKSPACE_SOURCES) {
    const source = join(PACKAGES, name, "src/index.ts");
    await Bun.write(
      join(nodeModules, "@anbase", name, "index.ts"),
      `export * from ${JSON.stringify(source)};\n`,
    );
  }
  for (const [name, owner] of Object.entries(LINKED)) {
    const manifest = Bun.resolveSync(
      `${name}/package.json`,
      join(PACKAGES, owner),
    );
    const link = join(nodeModules, name);
    if (!existsSync(link)) symlinkSync(dirname(manifest), link);
  }
  await Bun.write(join(nodeModules, "@demo/shared/config.ts"), CONFIG);
}

export interface Harness {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Writes `files` into `<root>/harness` and runs `entry` there with only PATH and `env` set. */
export async function runGenerated(
  root: string,
  files: Readonly<Record<string, string>>,
  entry: string,
  env: Readonly<Record<string, string>>,
): Promise<Harness> {
  const harness = join(root, "harness");
  await linkDependencies(harness);
  for (const [name, content] of Object.entries(files)) {
    await Bun.write(join(harness, name), content);
  }
  const child = Bun.spawnSync([process.execPath, entry], {
    cwd: harness,
    env: { PATH: process.env.PATH ?? "", ...env },
  });
  return {
    exitCode: child.exitCode,
    stdout: child.stdout.toString(),
    stderr: child.stderr.toString(),
  };
}

/** S3 settings the generated store accepts; nothing listens at the endpoint. */
export const S3_SETTINGS = {
  S3_BUCKET: "uploads",
  S3_ENDPOINT: "http://127.0.0.1:9",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
};

export const MISSING_S3_SETTING =
  "Invalid environment configuration - S3_BUCKET";
