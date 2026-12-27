import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MANIFEST_PATH, newManifest, recordModule } from "@anbase/scaffold";
import { runSetup } from "../src/commands/setup";
import { CLI_ERROR_CODE } from "../src/contract/codes";
import { portInUse } from "../src/setup/ports";

// Installs from npm, runs create-next-app and starts Postgres in Docker, so it
// runs through `bun run test:first-steps`: the gate also runs on release pull
// requests, whose package versions npm does not have yet.
const enabled = process.env.ANBASE_FIRST_STEPS === "1";

const CLI = resolve(import.meta.dir, "../src/index.ts");
const APP = "anbase-first-app";
const README_COMMAND = /^ {3}(?! |```)(.+)$/gm;
const BY_HAND = "## Setup by hand";
const SETUP = "bun run setup";
const START = "bun run dev";
const STYLESHEET = /\/_next\/static\/[^"\\]+\.css/;
const TIMEOUT_MS = 300_000;

let dir: string;
let dev: Bun.Subprocess | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-first-steps-"));
});

afterEach(async () => {
  if (dev) {
    process.kill(-dev.pid, "SIGINT");
    await dev.exited;
    dev = undefined;
  }
  const app = join(dir, APP);
  if (existsSync(join(app, ".env")))
    run(["docker", "compose", "down", "--volumes"], app);
  rmSync(dir, { recursive: true, force: true });
});

/** No registry or login of the person running the test: what a new user has. */
function env(): Record<string, string | undefined> {
  return {
    PATH: process.env.PATH,
    HOME: join(dir, "home"),
    // Docker Desktop keeps the compose plugin here.
    DOCKER_CONFIG: join(homedir(), ".docker"),
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: optional, speeds up a run by hand, outside turbo.
    BUN_INSTALL_CACHE_DIR: process.env.BUN_INSTALL_CACHE_DIR,
  };
}

function exitOf(command: readonly string[], cwd: string) {
  const result = Bun.spawnSync([...command], { cwd, env: env() });
  return {
    code: result.exitCode,
    output: `${result.stdout}${result.stderr}`,
  };
}

function run(command: readonly string[], cwd: string): void {
  const { code, output } = exitOf(command, cwd);
  expect(code, `${command.join(" ")}\n${output}`).toBe(0);
}

/** Web, API and Postgres, below the range the system hands out to other programs meanwhile. */
async function freeBlock(): Promise<number> {
  for (let block = 21_000; block < 32_000; block += 10) {
    const ports = [block, block + 1, block + 2];
    const used = await Promise.all(ports.map(portInUse));
    if (!used.includes(true)) return block;
  }
  throw new Error("no free block of ports");
}

async function answered(url: string): Promise<string> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const response = await fetch(url).catch(() => undefined);
    if (response?.ok) return await response.text();
    await Bun.sleep(500);
  }
  throw new Error(`${url} did not answer`);
}

test.skipIf(!enabled)(
  "a new project passes check and starts by following its README",
  async () => {
    const block = await freeBlock();
    const answer = `base.portBlock=${block}`;
    run(
      ["bun", CLI, "init", APP, "--preset", "full", "--answer", answer, "-y"],
      dir,
    );
    const app = join(dir, APP);
    const readme = readFileSync(join(app, "README.md"), "utf8");
    const [firstSteps = ""] = readme.split(BY_HAND);
    const commands = [...firstSteps.matchAll(README_COMMAND)].map(
      ([, command]) => command ?? "",
    );
    expect(commands).toEqual(["bun install", SETUP, "bun run check", START]);

    // This checkout's CLI, since the project's own comes from npm.
    const setup = ["bun", CLI, "setup", "--yes"];
    run(["bun", "install"], app);
    run(setup, app);
    const settings = readFileSync(join(app, ".env"), "utf8");
    expect(settings).toMatch(/^BETTER_AUTH_SECRET=[0-9a-f]{64}$/m);
    run(setup, app);
    expect(readFileSync(join(app, ".env"), "utf8")).toBe(settings);

    run(["bun", "run", "check"], app);
    const wrong = join(app, "apps/backend/src/wrong.ts");
    writeFileSync(wrong, 'export const port: number = "8080";\n');
    const failed = exitOf(["bun", "run", "check"], app);
    expect(failed.output).toContain("TS2322");
    expect(failed.code).not.toBe(0);
    rmSync(wrong);

    dev = Bun.spawn(["sh", "-c", START], {
      cwd: app,
      env: env(),
      stdio: ["ignore", "ignore", "ignore"],
      detached: true,
    });
    const web = `http://localhost:${block}`;
    const api = `http://localhost:${block + 1}`;
    const stylesheet = (await answered(web)).match(STYLESHEET)?.[0];
    expect(await answered(`${web}${stylesheet}`)).toContain(".max-w-3xl");
    expect(await answered(`${api}/healthz`)).toContain("ok");
    const signUp = await fetch(`${api}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: web },
      body: JSON.stringify({
        name: "Ada",
        email: "ada@example.com",
        password: "correct-horse-9",
      }),
    });
    expect(signUp.status).toBe(200);
  },
  TIMEOUT_MS,
);

test("setup refuses credentials the provider refuses, and never replaces a value in .env", async () => {
  const manifest = newManifest({
    appName: "demo",
    scope: "@demo",
    preset: "full",
  });
  recordModule(manifest, "auth", "0.27.1", {});
  recordModule(manifest, "email", "0.4.0", {});
  mkdirSync(join(dir, ".anbase"));
  writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(manifest));
  writeFileSync(
    join(dir, ".env.example"),
    "PORT=8080\nBETTER_AUTH_SECRET=\nGOOGLE_CLIENT_ID=\nGOOGLE_CLIENT_SECRET=\nEMAIL_PROVIDER=logging\nEMAIL_FROM_ADDRESS=\n",
  );
  const mine = "PORT=9000\nBETTER_AUTH_SECRET=mine\n";
  const envPath = join(dir, ".env");
  writeFileSync(envPath, mine);
  const setup = (error: string, set: readonly string[] = []) =>
    runSetup(
      {
        cwd: dir,
        set,
        skipChecks: false,
        environment: { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "typed" },
        http: async () => Response.json({ error }, { status: 401 }),
      },
      { json: true },
    );

  await expect(setup("invalid_client")).rejects.toMatchObject({
    code: CLI_ERROR_CODE.CHECK_FAILED,
  });
  expect(readFileSync(envPath, "utf8")).toBe(mine);
  await expect(
    setup("invalid_grant", ["GOOGLE_CLIENT_SECRET=typed"]),
  ).rejects.toMatchObject({ code: CLI_ERROR_CODE.INVALID_FLAG_VALUE });

  const { data } = await setup("invalid_grant");
  expect(JSON.stringify(data)).not.toContain("typed");
  const written = readFileSync(envPath, "utf8");
  expect(written).toStartWith(mine);
  expect(written).toContain("GOOGLE_CLIENT_ID=id\n");
  expect(written).toContain("GOOGLE_CLIENT_SECRET=typed\n");
  expect(written).toContain("EMAIL_PROVIDER=logging");
});

test("setup refuses a secret .env cannot hold, without repeating it or writing anything", async () => {
  const manifest = newManifest({
    appName: "demo",
    scope: "@demo",
    preset: "full",
  });
  recordModule(manifest, "auth", "0.27.1", {});
  mkdirSync(join(dir, ".anbase"));
  writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(manifest));
  writeFileSync(join(dir, ".env.example"), "BETTER_AUTH_SECRET=\n");
  const secret = 'p$HOME"q';

  const refused = await runSetup(
    {
      cwd: dir,
      set: [],
      skipChecks: false,
      environment: { BETTER_AUTH_SECRET: secret },
    },
    { json: true },
  ).catch((err: unknown) => err);

  expect(refused).toMatchObject({ code: CLI_ERROR_CODE.INVALID_FLAG_VALUE });
  expect(String(refused)).toContain("BETTER_AUTH_SECRET");
  expect(String(refused)).not.toContain(secret);
  expect(existsSync(join(dir, ".env"))).toBe(false);
});
