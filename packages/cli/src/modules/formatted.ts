import {
  CTX_TARGET,
  type Ctx,
  ExecError,
  exists,
  read,
  write,
} from "@anbase/scaffold";
import { BIOME_PACKAGE, DEFAULT_FORMATTER } from "../formatter";
import { BIOME_CONFIG_PATH } from "./biome-config";
import { MODULE_WARNING_CODE, warn } from "./warnings";

export const FORMAT_OUTCOME = {
  formatted: "formatted",
  /** Nothing to run: a render, or a project without biome. */
  unformatted: "unformatted",
  failed: "failed",
} as const;

export type FormatOutcome =
  | { kind: typeof FORMAT_OUTCOME.formatted; content: string }
  | { kind: typeof FORMAT_OUTCOME.unformatted }
  | { kind: typeof FORMAT_OUTCOME.failed; reason: string };

const runs = new WeakMap<Ctx, Map<string, Promise<FormatOutcome>>>();

async function runBiome(
  ctx: Ctx,
  path: string,
  content: string,
): Promise<FormatOutcome> {
  if (ctx.target !== CTX_TARGET.disk) {
    return { kind: FORMAT_OUTCOME.unformatted };
  }
  if (!(await ctx.exists(BIOME_CONFIG_PATH))) {
    return { kind: FORMAT_OUTCOME.unformatted };
  }
  const args = [BIOME_PACKAGE, "check", "--write", `--stdin-file-path=${path}`];
  try {
    const { stdout } = await ctx.exec(DEFAULT_FORMATTER.command, args, {
      silent: true,
      stdin: content,
    });
    return { kind: FORMAT_OUTCOME.formatted, content: stdout };
  } catch (err) {
    if (!(err instanceof ExecError)) throw err;
    const reason = err.stderr.trim() || err.stdout.trim() || err.message;
    return { kind: FORMAT_OUTCOME.failed, reason };
  }
}

/**
 * `content` as the project's biome writes it at `path`, the way `init` and
 * `add` leave generated files. Biome reads stdin and answers on stdout with
 * the project's own config (extends and overrides included), writing no
 * file. Memoised per ctx: several hooks of one run compare the same render.
 */
export function formatLikeProject(
  ctx: Ctx,
  path: string,
  content: string,
): Promise<FormatOutcome> {
  let cache = runs.get(ctx);
  if (cache === undefined) {
    cache = new Map();
    runs.set(ctx, cache);
  }
  const key = `${path}\u0000${content}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const outcome = runBiome(ctx, path, content);
  cache.set(key, outcome);
  return outcome;
}

/**
 * Rewrites a file a generator CLI wrote (better-auth's `auth generate`) as
 * the project's biome would, since `anbase upgrade --apply` formats only the
 * files it merged. On a biome failure the file stays as generated, with a
 * warning.
 */
export async function formatInPlace(ctx: Ctx, path: string): Promise<void> {
  // The generator's output is not a file anbase records, so it is read and
  // rewritten outside the ledger; `ctx.write` would record it as patched.
  const file = ctx.resolve(path);
  if (!(await exists(file))) return;
  const content = await read(file);
  const outcome = await formatLikeProject(ctx, path, content);
  if (outcome.kind === FORMAT_OUTCOME.failed) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_UNFORMATTED,
      `${path} was left unformatted: ${outcome.reason}`,
    );
    return;
  }
  if (outcome.kind !== FORMAT_OUTCOME.formatted) return;
  if (outcome.content === content) return;
  await write(file, outcome.content, { overwrite: true });
}
