import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Answers } from "@anbase/scaffold";
import { defaultAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { DEFAULT_SETUP_SCRIPT } from "../src/modules/github-actions/providers/github/validate";
import { renderCi } from "../src/modules/github-actions/render";

// A stand-in for gh on PATH: a missing environment answers 404 with its
// body on stdout (as gh does), every write is logged, and secret and
// variable values are read from stdin and logged by length only.
const STUB_GH = `#!/usr/bin/env bash
set -u
log="$STUB_LOG"
printf 'argv:%s\\n' "$*" >>"$log"
if [[ "$1" == repo && "$2" == view ]]; then echo acme/demo; exit 0; fi
if [[ "$1" == secret || "$1" == variable ]]; then
  value="$(cat)"
  printf 'set:%s:%s:len=%s\\n' "$1" "$*" "\${#value}" >>"$log"
  exit 0
fi
if [[ "$1" == api ]]; then
  shift
  method=GET
  if [[ "$1" == --method ]]; then method="$2"; shift 2; fi
  path="$1"
  case "$method:$path" in
    GET:repos/acme/demo) echo private; exit 0 ;;
    GET:repos/acme/demo/environments/*/deployment-branch-policies)
      echo '{"message":"Not Found","status":"404"}'; exit 1 ;;
    GET:repos/acme/demo/environments/*)
      echo '{"message":"Not Found","status":"404"}'; exit 1 ;;
    PUT:repos/acme/demo/environments/*)
      printf 'put:%s:%s\\n' "$path" "$(jq -c .)" >>"$log"; exit 0 ;;
    POST:*) printf 'post:%s\\n' "$path" >>"$log"; exit 0 ;;
    GET:users/*) echo '{"type":"User","id":1}'; exit 0 ;;
    GET:orgs/*) echo '{"type":"Team","id":2}'; exit 0 ;;
  esac
fi
echo "stub gh: unexpected $*" >&2
exit 2
`;

const OBSERVED: readonly BuiltInModuleId[] = [
  "anbase",
  "turborepo",
  "db",
  "terraform",
  "backend-workers",
];

function defaults(id: BuiltInModuleId, extra: Answers = {}): Answers {
  const [module] = modulesByIds([id]);
  if (!module) throw new Error(`no module ${id}`);
  return { ...defaultAnswers(module), ...extra };
}

function setupScript(): string {
  const siblings: Record<string, Answers> = {};
  for (const id of OBSERVED) siblings[id] = defaults(id);
  siblings.anbase = defaults("anbase", { registry: "npm" });
  siblings.db = defaults("db", { appRole: "app_user" });
  siblings["backend-workers"] = defaults("backend-workers", {
    environments: "dev,prd",
  });
  const rendered = renderCi(
    "demo",
    defaults("github-actions", { applyReviewers: "octocat,prd:team:platform" }),
    siblings,
  );
  const script = rendered.files.get(DEFAULT_SETUP_SCRIPT);
  if (script === undefined) throw new Error("no setup script");
  return script;
}

/** Every value the script sets, and whether it is optional. */
function values(script: string): { name: string; optional: boolean }[] {
  const lines = script
    .split("\n")
    .filter((line) => /^set_(secret|variable) /.test(line));
  return lines.map((line) => ({
    name: line.split('"')[1] ?? "",
    optional: line.endsWith('"optional"'),
  }));
}

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-setup-ci-"));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "repo"));
  mkdirSync(join(dir, "keys"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function run(env: Record<string, string>) {
  await Bun.write(join(dir, "bin", "gh"), STUB_GH);
  chmodSync(join(dir, "bin", "gh"), 0o755);
  const repo = join(dir, "repo");
  Bun.spawnSync(["git", "init", "-q"], { cwd: repo });
  const script = join(repo, "setup-ci");
  await Bun.write(script, setupScript());
  const log = join(dir, "gh.log");
  await Bun.write(log, "");
  const result = Bun.spawnSync(["bash", script], {
    cwd: repo,
    env: {
      PATH: `${join(dir, "bin")}:${process.env.PATH ?? ""}`,
      HOME: dir,
      DEMO_KEYS_DIR: join(dir, "keys"),
      STUB_LOG: log,
      ...env,
    },
  });
  return {
    code: result.exitCode,
    stderr: result.stderr.toString(),
    log: await Bun.file(log).text(),
  };
}

const VALUE = "s3cr3t-value-1234";

describe("the generated setup-ci against a stub gh", () => {
  test("with every value set it creates each environment first time and exits 0", async () => {
    const env: Record<string, string> = {};
    for (const { name } of values(setupScript())) env[name] = VALUE;
    const { code, stderr, log } = await run(env);
    expect(stderr).not.toContain("stub gh: unexpected");
    expect(code).toBe(0);
    const puts = log.split("\n").filter((line) => line.startsWith("put:"));
    expect(puts.length).toBeGreaterThan(0);
    for (const put of puts) {
      expect(put).toContain('"custom_branch_policies":true');
    }
    expect(log).toContain('{"type":"Team","id":2}');
    expect(log).toContain(`len=${VALUE.length}`);
    expect(log).not.toContain(VALUE);
  });

  test("without values it lists the required ones and exits 1; optional ones are a note", async () => {
    const script = setupScript();
    const env: Record<string, string> = {};
    for (const { name, optional } of values(script)) {
      if (!optional && name !== "NEON_API_KEY") env[name] = VALUE;
    }
    const { code, stderr } = await run(env);
    expect(code).toBe(1);
    expect(stderr).toContain("not set, no value found: secret NEON_API_KEY");
    expect(stderr).toContain(
      "note: not set, only needed by roots that use it:",
    );
    const optional = values(script).find((value) => value.optional);
    expect(optional).toBeDefined();
    expect(stderr).not.toContain(
      `not set, no value found: secret ${optional?.name}`,
    );
  });
});
