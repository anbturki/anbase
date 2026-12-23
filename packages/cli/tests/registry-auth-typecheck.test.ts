import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { REGISTRY, type RegistryItemId } from "../src/registry";

// Type-checks the auth screens a project copies against the real
// @anbase/auth-ui, @anbase/components and @anbase/forms builds.
const REPO = join(import.meta.dir, "../../..");
const TSC = join(REPO, "node_modules/.bin/tsc");
const TSC_TIMEOUT_MS = 60_000;

const ITEMS: readonly RegistryItemId[] = [
  "sign-in-form",
  "magic-link-form",
  "otp-request-form",
  "passkey-sign-in-button",
  "passkey-manager",
];

const WORKSPACE_PACKAGES = ["auth-ui", "components", "forms", "ui"] as const;

let dir: string;

function packageDir(name: string, from: string): string {
  return dirname(Bun.resolveSync(`${name}/package.json`, from));
}

function link(name: string, target: string): void {
  const path = join(dir, "node_modules", name);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-registry-tsc-"));
  const components = join(REPO, "packages/components");
  for (const name of WORKSPACE_PACKAGES) {
    link(`@anbase/${name}`, join(REPO, "packages", name));
  }
  link("react", packageDir("react", components));
  link("@types/react", packageDir("@types/react", components));
  link("lucide-react", packageDir("lucide-react", components));
  link("zod", packageDir("zod", join(REPO, "packages/forms")));
  for (const id of ITEMS) {
    for (const file of REGISTRY[id].files) {
      const path = join(dir, file.target);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, file.content);
    }
  }
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        jsx: "react-jsx",
        module: "esnext",
        moduleResolution: "bundler",
        target: "es2022",
        lib: ["dom", "es2022"],
        skipLibCheck: true,
        types: [],
      },
      include: ["src/**/*.tsx"],
    }),
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

test(
  "the auth screens type-check against the packages they import",
  () => {
    const result = Bun.spawnSync([TSC, "-p", "tsconfig.json"], { cwd: dir });
    const output = `${result.stdout.toString()}${result.stderr.toString()}`;
    expect({ exitCode: result.exitCode, output }).toEqual({
      exitCode: 0,
      output: "",
    });
  },
  TSC_TIMEOUT_MS,
);
