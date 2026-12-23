import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CLI_VERSION } from "../../src/cli-version";

const CLI = join(import.meta.dir, "../../src/index.ts");

export const HUMAN_OUTPUT_FIXTURE = join(
  import.meta.dir,
  "../fixtures/human-output.json",
);

/** Where a case runs: anywhere, or inside a freshly scaffolded empty-preset project. */
export const CASE_PLACES = {
  anywhere: "anywhere",
  project: "project",
} as const;
type CasePlace = (typeof CASE_PLACES)[keyof typeof CASE_PLACES];

interface HumanCase {
  args: readonly string[];
  place: CasePlace;
}

export const HUMAN_CASE_NAMES = [
  "help",
  "version",
  "unknownCommand",
  "missingFlagValue",
  "list",
  "doctor",
  "addDryRun",
  "upgradeDryRun",
  "ejectRefusal",
  "upstreamRefusal",
  "reattachRefusal",
] as const;
export type HumanCaseName = (typeof HUMAN_CASE_NAMES)[number];

const HUMAN_CASES: Record<HumanCaseName, HumanCase> = {
  help: { args: ["--help"], place: CASE_PLACES.anywhere },
  version: { args: ["--version"], place: CASE_PLACES.anywhere },
  unknownCommand: { args: ["foo"], place: CASE_PLACES.anywhere },
  missingFlagValue: { args: ["upgrade", "--cwd"], place: CASE_PLACES.anywhere },
  list: { args: ["list"], place: CASE_PLACES.anywhere },
  doctor: { args: ["doctor"], place: CASE_PLACES.project },
  addDryRun: {
    args: ["add", "turborepo", "--dry-run"],
    place: CASE_PLACES.project,
  },
  upgradeDryRun: { args: ["upgrade"], place: CASE_PLACES.project },
  ejectRefusal: {
    args: ["eject", "@anbase/logger", "--dryrun"],
    place: CASE_PLACES.project,
  },
  upstreamRefusal: {
    args: ["upstream", "@anbase/logger", "--dry_run"],
    place: CASE_PLACES.project,
  },
  reattachRefusal: {
    args: ["reattach", "@anbase/logger", "--froce"],
    place: CASE_PLACES.project,
  },
};

export interface HumanOutput {
  stdout: string;
  stderr: string;
  exit: number;
}

const DROPPED_ENV = ["CI", "NO_COLOR", "FORCE_COLOR"] as const;

// Colour forced on so escapes are pinned too; CI unset because the colour check and
// clack both read it.
function spawnEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    const dropped = DROPPED_ENV.some((name) => name === key);
    if (value !== undefined && !dropped) env[key] = value;
  }
  env.FORCE_COLOR = "1";
  env.TERM = "xterm-256color";
  return env;
}

const ANSI = String.raw`(?:\x1b\[[0-9;]*m)`;
const TIME_OF_DAY = /\b\d{2}:\d{2}:\d{2}\b/g;
const MODULE_VERSION = /(?<![\d.])v\d+\.\d+\.\d+\b/g;
// A clack box's width follows its longest line, which holds the temp path.
const BOX_RIGHT_EDGE = new RegExp(`(?: |${ANSI})* ${ANSI}*│${ANSI}*$`, "gm");
const BOX_RULE = new RegExp(`─+(${ANSI}*[╮╯])`, "g");

function normalise(text: string, dirs: readonly string[]): string {
  let out = text;
  for (const dir of dirs) out = out.replaceAll(dir, "<tmp>");
  return out
    .replaceAll(CLI_VERSION, "<cli-version>")
    .replace(TIME_OF_DAY, "<time>")
    .replace(MODULE_VERSION, "v<version>")
    .replace(BOX_RIGHT_EDGE, "")
    .replace(BOX_RULE, "─$1");
}

async function runCli(
  args: readonly string[],
  cwd: string,
  readAfterMs = 0,
): Promise<HumanOutput> {
  const proc = Bun.spawn(["bun", CLI, ...args], {
    cwd,
    env: spawnEnv(),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  await Bun.sleep(readAfterMs);
  const [stdout, stderr, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exit };
}

/** A short /tmp path, so clack never wraps it inside a box line. */
export interface HumanOutputPlaces {
  anywhere: string;
  project: string;
  dispose(): void;
}

export async function prepareHumanOutputPlaces(): Promise<HumanOutputPlaces> {
  const anywhere = realpathSync(mkdtempSync("/tmp/ag-"));
  const root = realpathSync(mkdtempSync("/tmp/ag-"));
  const init = await runCli(
    ["init", "app", "--preset", "empty", "--yes"],
    root,
  );
  if (init.exit !== 0) {
    throw new Error(`init failed: ${init.stderr || init.stdout}`);
  }
  return {
    anywhere,
    project: join(root, "app"),
    dispose() {
      rmSync(anywhere, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export async function captureHumanOutput(
  name: HumanCaseName,
  places: HumanOutputPlaces,
  options: { readAfterMs?: number } = {},
): Promise<HumanOutput> {
  const spec = HUMAN_CASES[name];
  const cwd = places[spec.place];
  const dirs = [places.project, places.anywhere];
  const raw = await runCli(spec.args, cwd, options.readAfterMs);
  return {
    stdout: normalise(raw.stdout, dirs),
    stderr: normalise(raw.stderr, dirs),
    exit: raw.exit,
  };
}
