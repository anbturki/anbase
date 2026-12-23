import type { ChildProcess } from "node:child_process";
import { BadRequestError } from "@anbase/errors";
import { DEV_TOOLS_DEFAULTS } from "./defaults";
import type { DevScriptResult, DevScriptRunner } from "./ports";

export const SCRIPT_MISSING_CODE = "SCRIPT_MISSING";

export interface PackageScriptRunnerOptions {
  /** Directories to look in, in order: the script runs in the first whose package.json names it. */
  dirs: readonly string[];
  /** Default: `DEV_TOOLS_DEFAULTS.typecheckScript`. */
  script?: string;
  /** The command the script name is appended to. Default: `DEV_TOOLS_DEFAULTS.scriptCommand` (`bun run`). */
  command?: readonly string[];
  /** Default: `DEV_TOOLS_DEFAULTS.scriptTimeoutMs`. */
  timeoutMs?: number;
  /** Default: `DEV_TOOLS_DEFAULTS.maxScriptOutput`. */
  maxOutput?: number;
  /** After a timeout's SIGTERM, how long before SIGKILL. Default: `DEV_TOOLS_DEFAULTS.scriptKillGraceMs`. */
  killGraceMs?: number;
  /** After the script exits, how long to wait for its output pipes to close. Default: `DEV_TOOLS_DEFAULTS.scriptExitSettleMs`. */
  exitSettleMs?: number;
}

interface PackageManifest {
  scripts?: Record<string, unknown>;
}

const MANIFEST = "package.json";
const STOP_SIGNAL = "SIGTERM";
const KILL_SIGNAL = "SIGKILL";

function isManifest(value: unknown): value is PackageManifest {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The scripts `dir`'s package.json declares; none when it has no readable one. */
async function scriptsOf(dir: string): Promise<Record<string, unknown>> {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
  } catch {
    return {};
  }
  return isManifest(parsed) ? (parsed.scripts ?? {}) : {};
}

/** The first of `dirs` whose package.json names `script`; a SCRIPT_MISSING refusal listing what each has otherwise. */
async function scriptDir(
  dirs: readonly string[],
  script: string,
): Promise<string> {
  const seen: string[] = [];
  for (const dir of dirs) {
    const scripts = await scriptsOf(dir);
    if (typeof scripts[script] === "string") return dir;
    seen.push(`${dir}: ${Object.keys(scripts).join(", ") || "none"}`);
  }
  throw new BadRequestError(
    `No ${MANIFEST} has a "${script}" script (${seen.join("; ")}). Add one, or point the runner at another script.`,
    undefined,
    SCRIPT_MISSING_CODE,
  );
}

function tail(
  output: string,
  max: number,
): { output: string; truncated: boolean } {
  if (output.length <= max) return { output, truncated: false };
  return { output: output.slice(-max), truncated: true };
}

/** Signals the script and everything it started: it leads its own process group. */
function signalGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, signal);
  } catch {
    // Already gone.
  }
}

/** SIGTERM to the group, then SIGKILL once `graceMs` has passed. */
function stopGroup(pid: number | undefined, graceMs: number): NodeJS.Timeout {
  signalGroup(pid, STOP_SIGNAL);
  return setTimeout(() => signalGroup(pid, KILL_SIGNAL), graceMs);
}

/**
 * The exit code once the script exits. `close` waits for its output pipes,
 * which a child the script left behind can hold open, so an `exit` also
 * settles it after `settleMs`.
 */
function exitOf(child: ChildProcess, settleMs: number): Promise<number | null> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
    child.once("exit", (code) => {
      setTimeout(() => resolve(code), settleMs);
    });
  });
}

async function runScript(
  options: Required<PackageScriptRunnerOptions>,
): Promise<DevScriptResult> {
  const cwd = await scriptDir(options.dirs, options.script);
  const { spawn } = await import("node:child_process");
  const [program, ...args] = options.command;
  if (program === undefined)
    throw new RangeError("command must name a program.");
  const command = [program, ...args, options.script];
  const started = performance.now();
  const child = spawn(program, [...args, options.script], {
    cwd,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let truncated = false;
  const collect = (chunk: Buffer) => {
    const kept = tail(output + chunk.toString("utf8"), options.maxOutput);
    output = kept.output;
    truncated ||= kept.truncated;
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  let timedOut = false;
  let killTimer: NodeJS.Timeout | undefined;
  const timer = setTimeout(() => {
    timedOut = true;
    killTimer = stopGroup(child.pid, options.killGraceMs);
  }, options.timeoutMs);
  // A server restart (bun --watch) must not leave the group running.
  const onServerExit = () => signalGroup(child.pid, KILL_SIGNAL);
  process.once("exit", onServerExit);
  const exitCode = await exitOf(child, options.exitSettleMs).finally(() => {
    clearTimeout(timer);
    clearTimeout(killTimer);
    process.off("exit", onServerExit);
    signalGroup(child.pid, KILL_SIGNAL);
  });
  return {
    script: options.script,
    cwd,
    command,
    exitCode,
    timedOut,
    durationMs: Math.round(performance.now() - started),
    output,
    truncated,
  };
}

/**
 * Runs a package.json script the project already has (its `typecheck`, by
 * default), read from the manifest on every call, so the tool runs what the
 * project's own CI runs. One run at a time: a call made while one is going
 * gets that run's result.
 */
export function packageScriptRunner(
  options: PackageScriptRunnerOptions,
): DevScriptRunner {
  const resolved: Required<PackageScriptRunnerOptions> = {
    dirs: options.dirs,
    script: options.script ?? DEV_TOOLS_DEFAULTS.typecheckScript,
    command: options.command ?? DEV_TOOLS_DEFAULTS.scriptCommand,
    timeoutMs: options.timeoutMs ?? DEV_TOOLS_DEFAULTS.scriptTimeoutMs,
    maxOutput: options.maxOutput ?? DEV_TOOLS_DEFAULTS.maxScriptOutput,
    killGraceMs: options.killGraceMs ?? DEV_TOOLS_DEFAULTS.scriptKillGraceMs,
    exitSettleMs: options.exitSettleMs ?? DEV_TOOLS_DEFAULTS.scriptExitSettleMs,
  };
  let running: Promise<DevScriptResult> | undefined;
  return {
    run() {
      running ??= runScript(resolved).finally(() => {
        running = undefined;
      });
      return running;
    },
  };
}
