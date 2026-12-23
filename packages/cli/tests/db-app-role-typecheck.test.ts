import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Answers, createCtx, createLogger, run } from "@anbase/scaffold";
import { modulesByIds } from "../src/discovery";

const REPO = join(import.meta.dir, "../../..");
const TSC = join(REPO, "node_modules/.bin/tsc");
const APP_ROLE_TEST = "packages/db/src/app-role.test.ts";
const TSC_TIMEOUT_MS = 30_000;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-app-role-tsc-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function packageDir(name: string, from: string): string {
  return dirname(Bun.resolveSync(`${name}/package.json`, from));
}

// The only packages the generated test imports or types against, linked
// from this repo's install so the check runs offline.
function linkDependencies(): void {
  const typesBun = realpathSync(join(REPO, "node_modules/@types/bun"));
  const bunTypes = packageDir("bun-types", typesBun);
  const links: Record<string, string> = {
    postgres: packageDir("postgres", join(REPO, "packages/db")),
    "@types/bun": typesBun,
    "bun-types": bunTypes,
    "@types/node": packageDir("@types/node", bunTypes),
  };
  for (const [name, target] of Object.entries(links)) {
    const link = join(dir, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(target, link);
  }
}

async function renderDb(db: Answers): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, modulesByIds(["base", "anbase", "shared", "db"]), {
    answers: { db },
  });
}

function typecheck(): { exitCode: number; output: string } {
  const config = join(dir, "tsconfig.app-role.json");
  writeFileSync(
    config,
    JSON.stringify({ extends: "./tsconfig.base.json", files: [APP_ROLE_TEST] }),
  );
  const result = Bun.spawnSync([TSC, "--noEmit", "-p", config], { cwd: dir });
  return {
    exitCode: result.exitCode,
    output: `${result.stdout.toString()}${result.stderr.toString()}`,
  };
}

describe("the generated app-role test", () => {
  const VARIANTS: Record<string, Answers> = {
    dml: { appRole: "app_user" },
    read: {
      appRole: "app_user",
      appRoleAccess: "read",
      appRoleLedgerRead: false,
      revokePublicCreate: false,
    },
  };

  for (const [name, answers] of Object.entries(VARIANTS)) {
    test(
      `typechecks under the project's tsconfig (${name})`,
      async () => {
        await renderDb(answers);
        linkDependencies();

        const { exitCode, output } = typecheck();

        expect(output).toBe("");
        expect(exitCode).toBe(0);
      },
      TSC_TIMEOUT_MS,
    );
  }
});
