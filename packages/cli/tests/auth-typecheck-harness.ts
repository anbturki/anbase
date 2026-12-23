import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { AuthAnswers } from "../src/modules/auth";
import { renderAuth } from "./auth-mcp-render";

// Renders the auth module and type-checks the generated backend and client
// auth files under the generated tsconfig, against the real better-auth.
const REPO = join(import.meta.dir, "../../..");
const CLI = join(REPO, "packages/cli");
const TSC = join(REPO, "node_modules/.bin/tsc");
export const BACKEND_LIB = "apps/backend/src/lib";
export const CLIENT_LIB = "apps/client/src/lib";
export const TSC_TIMEOUT_MS = 60_000;

const BETTER_AUTH_PACKAGES = [
  "better-auth",
  "@better-auth/api-key",
  "@better-auth/cimd",
  "@better-auth/mcp",
  "@better-auth/oauth-provider",
  "@better-auth/passkey",
] as const;

const WORKSPACE_PACKAGES = [
  "auth",
  "auth-ui",
  "elysia",
  "email",
  "env",
  "errors",
  "logger",
  "rate-limit",
  "sent-links",
] as const;

function packageDir(name: string, from: string): string {
  return dirname(Bun.resolveSync(`${name}/package.json`, from));
}

function link(dir: string, name: string, target: string): void {
  const path = join(dir, "node_modules", name);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
}

function writeStubPackage(
  dir: string,
  name: string,
  files: Record<string, string>,
  exports: Record<string, string>,
): void {
  const root = join(dir, "node_modules", name);
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name, type: "module", exports }),
  );
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(join(root, file), content);
  }
}

function linkPackages(dir: string): void {
  for (const name of BETTER_AUTH_PACKAGES) {
    link(dir, name, packageDir(name, CLI));
  }
  for (const name of WORKSPACE_PACKAGES) {
    link(dir, `@anbase/${name}`, join(REPO, "packages", name));
  }
  const typesBun = realpathSync(join(REPO, "node_modules/@types/bun"));
  const bunTypes = packageDir("bun-types", typesBun);
  link(dir, "@types/bun", typesBun);
  link(dir, "bun-types", bunTypes);
  link(dir, "@types/node", packageDir("@types/node", bunTypes));
  link(dir, "zod", packageDir("zod", join(REPO, "packages/env")));
  link(dir, "elysia", packageDir("elysia", join(REPO, "packages/elysia")));
  const components = join(REPO, "packages/components");
  link(dir, "react", packageDir("react", components));
  link(dir, "@types/react", packageDir("@types/react", components));
}

function stubProjectPackages(dir: string): void {
  writeStubPackage(
    dir,
    "@demo/db",
    {
      "index.d.ts":
        "export declare const database: { db: Record<string, unknown> };\n",
    },
    { ".": "./index.d.ts" },
  );
  const sentLinks = readFileSync(
    join(dir, "packages/shared/sent-links/index.ts"),
    "utf8",
  );
  writeStubPackage(
    dir,
    "@demo/shared",
    {
      "config.d.ts":
        'export declare const config: { cors: { origins: string[] }; env: { isProduction: boolean }; log: { level: "info" } };\n',
      "sent-links.ts": sentLinks,
    },
    { "./config": "./config.d.ts", "./sent-links": "./sent-links.ts" },
  );
}

export interface Typecheck {
  readonly exitCode: number;
  readonly output: string;
  readonly dir: string;
}

/** `probes` are extra files (path relative to the project) typechecked with the generated ones. */
export async function typecheckGeneratedAuth(
  answers: AuthAnswers,
  probes: Record<string, string> = {},
): Promise<Typecheck> {
  const dir = mkdtempSync(join(tmpdir(), "anbase-auth-tsc-"));
  try {
    await renderAuth(dir, answers);
    linkPackages(dir);
    stubProjectPackages(dir);
    for (const [path, content] of Object.entries(probes)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
    writeFileSync(
      join(dir, "tsconfig.auth.json"),
      JSON.stringify({
        extends: "./tsconfig.base.json",
        compilerOptions: { jsx: "react-jsx", types: ["bun"] },
        include: [
          `${BACKEND_LIB}/**/*.ts`,
          "apps/backend/src/routes/auth.ts",
          "apps/backend/src/scripts/**/*.ts",
          `${CLIENT_LIB}/auth-client*.ts`,
          `${CLIENT_LIB}/auth-port.ts`,
        ],
      }),
    );
    const result = Bun.spawnSync(
      [TSC, "--noEmit", "-p", "tsconfig.auth.json"],
      {
        cwd: dir,
      },
    );
    return {
      exitCode: result.exitCode,
      output: `${result.stdout.toString()}${result.stderr.toString()}`,
      dir,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
