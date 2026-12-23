import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { abortableSpawn, currentExecSignal, stopOnAbort } from "../exec-signal";
import { MergeError, type TemplateMerger } from "./port";

const LOCAL_LABEL = "local";
const BASE_LABEL = "base";
const OTHER_LABEL = "anbase";
// https://git-scm.com/docs/git-merge-file: "negative on error, and the number
// of conflicts otherwise (truncated to 127 ...)". A negative status reaches
// the parent as 255, so anything above 127 is an error.
const MAX_CONFLICT_EXIT = 127;
// git merge-file's default marker size is seven characters.
const CONFLICT_MARKER = new RegExp(
  `^(<{7} ${LOCAL_LABEL}|>{7} ${OTHER_LABEL})$`,
  "m",
);

/** Whether `text` still holds a conflict this merger wrote inline. */
export function hasConflictMarkers(text: string): boolean {
  return CONFLICT_MARKER.test(text);
}

interface SpawnResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

async function git(args: readonly string[], cwd: string): Promise<SpawnResult> {
  const signal = currentExecSignal();
  const proc = Bun.spawn(["git", ...args], {
    ...abortableSpawn(signal),
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const stop = stopOnAbort(proc, signal);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  stop();
  return { exitCode, stdout, stderr };
}

async function withScratch<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "anbase-merge-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function createGitMerger(): TemplateMerger {
  return {
    kind: "git",

    async merge({ local, base, other }) {
      return await withScratch(async (dir) => {
        await Bun.write(join(dir, LOCAL_LABEL), local);
        await Bun.write(join(dir, BASE_LABEL), base);
        await Bun.write(join(dir, OTHER_LABEL), other);
        const result = await git(
          [
            "merge-file",
            "-p",
            "-L",
            LOCAL_LABEL,
            "-L",
            BASE_LABEL,
            "-L",
            OTHER_LABEL,
            LOCAL_LABEL,
            BASE_LABEL,
            OTHER_LABEL,
          ],
          dir,
        );
        if (result.exitCode > MAX_CONFLICT_EXIT) {
          throw new MergeError("git", result.exitCode, result.stderr);
        }
        return { content: result.stdout, conflicts: result.exitCode };
      });
    },

    // `--no-index` implies `--exit-code`, so 1 means "differs". It also
    // exits 1 on a bad path, which only an empty stdout tells apart.
    async diff(local, other, path) {
      if (local === other) return "";
      return await withScratch(async (dir) => {
        const from = join(LOCAL_LABEL, path);
        const to = join(OTHER_LABEL, path);
        await Bun.write(join(dir, from), local);
        await Bun.write(join(dir, to), other);
        const result = await git(
          [
            "diff",
            "--no-index",
            "--no-color",
            "--no-ext-diff",
            "--no-prefix",
            from,
            to,
          ],
          dir,
        );
        if (result.exitCode === 1 && result.stdout.length > 0) {
          return result.stdout;
        }
        if (result.exitCode === 0) return "";
        throw new MergeError("git", result.exitCode, result.stderr);
      });
    },
  };
}
