import { join } from "node:path";
import {
  ExecError,
  exec,
  exists,
  type FormatterCommand,
  type RenderFormatter,
  type WrittenFormatter,
} from "@anbase/scaffold";
import { colors } from "./colors";
import { WARN_LABEL } from "./contract/spelling";
import { BIOME_CONFIG_PATH } from "./modules/biome-config";

export const BIOME_PACKAGE = "@biomejs/biome";

/**
 * Modules emit JSON via JSON.stringify and TS via template strings; this pass
 * normalizes everything to the generated project's own biome config. Gated on
 * biome.json so an unformatted project (no biome module) is left alone.
 */
export const DEFAULT_FORMATTER: FormatterCommand = {
  command: "bunx",
  args: [BIOME_PACKAGE, "check", "--write", "."],
  onlyIfExists: BIOME_CONFIG_PATH,
};

/**
 * The same pass over a render, run from the project so bunx resolves the
 * project's pinned biome rather than fetching the latest into an empty dir.
 * `--config-path` points biome at the rendered config instead of the local
 * one, which the user may have edited.
 */
export function renderFormatter(projectDir: string): RenderFormatter {
  return async (dir) => {
    const config = join(dir, BIOME_CONFIG_PATH);
    if (!(await exists(config))) return;
    const args = [BIOME_PACKAGE, "check", "--write", "--config-path", config];
    try {
      await exec("bunx", [...args, dir], { cwd: projectDir, silent: true });
    } catch (err) {
      // `check --write` still exits non-zero when lint findings remain after
      // fixing; the files are formatted either way, as they are on init.
      if (!(err instanceof ExecError)) throw err;
    }
  };
}

/**
 * `format` leaves lint alone; `check` also applies biome's safe lint fixes
 * (organize-imports included).
 */
export const BIOME_FILE_MODES = { format: "format", check: "check" } as const;

export type BiomeFileMode =
  (typeof BIOME_FILE_MODES)[keyof typeof BIOME_FILE_MODES];

type Warn = (message: string) => void;

/**
 * `upgrade --apply`'s rewritten files. `format`, not `check`: lint fixes
 * would also rewrite the user's code in a merged file.
 */
export function writtenFormatter(
  run: typeof exec = exec,
  warn: Warn = console.warn,
): WrittenFormatter {
  return biomeFilesFormatter(BIOME_FILE_MODES.format, run, warn);
}

/** `component add`'s copied files: fresh anbase source, so lint fixes apply as on `init`. */
export function copiedFormatter(
  run: typeof exec = exec,
  warn: Warn = console.warn,
): WrittenFormatter {
  return biomeFilesFormatter(BIOME_FILE_MODES.check, run, warn);
}

/**
 * Runs biome over only `paths`, with the project's own config. Files biome
 * does not handle (.env, YAML) are skipped; a failure is reported, the files
 * stay written. No biome.json, nothing runs.
 */
function biomeFilesFormatter(
  mode: BiomeFileMode,
  run: typeof exec,
  warn: Warn,
): WrittenFormatter {
  return async (cwd, paths) => {
    if (!paths.length) return;
    if (!(await exists(join(cwd, BIOME_CONFIG_PATH)))) return;
    const args = [
      BIOME_PACKAGE,
      mode,
      "--write",
      "--files-ignore-unknown=true",
      "--no-errors-on-unmatched",
      ...paths,
    ];
    try {
      await run("bunx", args, { cwd, silent: true });
    } catch (err) {
      if (!(err instanceof ExecError)) throw err;
      const detail = err.stderr.trim() || err.stdout.trim() || err.message;
      warn(
        `${colors.yellow(WARN_LABEL)} biome ${mode} did not pass on ${paths.join(", ")}: ${detail}`,
      );
    }
  };
}
