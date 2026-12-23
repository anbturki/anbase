import { expect } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const CLI = join(import.meta.dir, "../../src/index.ts");
const DROPPED_ENV = ["CI", "FORCE_COLOR"] as const;

export interface CliRun {
  stdout: string;
  stderr: string;
  exit: number;
}

function spawnEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    const dropped = DROPPED_ENV.some((name) => name === key);
    if (value !== undefined && !dropped) env[key] = value;
  }
  env.NO_COLOR = "1";
  return env;
}

/** The built-from-source CLI with no terminal, as an agent runs it. */
export async function runCli(
  args: readonly string[],
  cwd: string,
): Promise<CliRun> {
  const proc = Bun.spawn(["bun", CLI, ...args], {
    cwd,
    env: spawnEnv(),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exit };
}

/** The one JSON document stdout holds; fails the test when there is anything else. */
export function onlyEnvelope(run: CliRun): Record<string, unknown> {
  const lines = run.stdout.split("\n").filter((line) => line !== "");
  expect(lines).toHaveLength(1);
  const parsed: unknown = JSON.parse(lines[0] ?? "");
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`not an envelope: ${run.stdout}`);
  }
  return Object.fromEntries(Object.entries(parsed));
}

/** Every file under `root` with its text, so a test can prove a run wrote nothing. */
export function treeOf(root: string, dir = ""): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(join(root, dir)).sort()) {
    const path = dir === "" ? name : `${dir}/${name}`;
    if (statSync(join(root, path)).isDirectory()) {
      Object.assign(files, treeOf(root, path));
    } else {
      files[path] = readFileSync(join(root, path), "utf8");
    }
  }
  return files;
}
