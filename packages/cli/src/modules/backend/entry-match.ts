import type { Ctx } from "@anbase/scaffold";
import { FORMAT_OUTCOME, formatLikeProject } from "../formatted";
import { BACKEND_ENTRY as ENTRY_PATH } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  ARRAY_COMMA,
  CHECK_SETS,
  type Checks,
  entryFile,
  type SkipPaths,
  sharedEntryFile,
} from "./entry-templates";
import { isRoutePath } from "./health";

export const MATCH = {
  generated: "generated",
  edited: "edited",
  /** The project's biome failed, so the file could not be compared. */
  failed: "failed",
} as const;

export type Match =
  | { kind: typeof MATCH.generated }
  | { kind: typeof MATCH.edited }
  | { kind: typeof MATCH.failed; reason: string };

const GENERATED: Match = { kind: MATCH.generated };
const EDITED = { kind: MATCH.edited } as const satisfies Match;

/** Whether `content` is `candidate` as anbase wrote it, or as the project's biome formatted it. */
export async function matchGenerated(
  ctx: Ctx,
  path: string,
  content: string,
  candidate: string,
): Promise<Match> {
  if (content === candidate) return GENERATED;
  const outcome = await formatLikeProject(ctx, path, candidate);
  switch (outcome.kind) {
    case FORMAT_OUTCOME.formatted:
      return outcome.content === content ? GENERATED : EDITED;
    case FORMAT_OUTCOME.unformatted:
      return EDITED;
    case FORMAT_OUTCOME.failed:
      return { kind: MATCH.failed, reason: outcome.reason };
  }
}

// The list as biome may lay it out: on one line, or one path per line with a
// trailing comma past the project's lineWidth, in either quote style.
const SKIP_PATHS_IN_FILE = /skipPaths: \[([^\]]*)\]/;
const QUOTED_PATH = /^(["'])([^"']*)\1$/;

function skipPathsIn(content: string): SkipPaths | undefined {
  const list = SKIP_PATHS_IN_FILE.exec(content)?.[1];
  if (list === undefined) return undefined;
  const items = list.split(ARRAY_COMMA).map((item) => item.trim());
  if (items.at(-1) === "") items.pop();
  const paths = items.map((item) => QUOTED_PATH.exec(item)?.[2]);
  const valid = paths.every(
    (path): path is string => path !== undefined && isRoutePath(path),
  );
  if (!valid || !paths.length) return undefined;
  return paths;
}

export type ListMatch =
  | { kind: typeof MATCH.generated; skipPaths: SkipPaths }
  | Exclude<Match, { kind: typeof MATCH.generated }>;

/**
 * A file `render` produced for some skipPaths list, and that list. The hooks
 * carry the list over, so a file rendered before the answers last changed
 * still counts as generated.
 */
export async function matchWithList(
  ctx: Ctx,
  path: string,
  content: string,
  render: (skipPaths: SkipPaths) => string,
): Promise<ListMatch> {
  const skipPaths = skipPathsIn(content);
  if (skipPaths === undefined) return { kind: MATCH.edited };
  const match = await matchGenerated(ctx, path, content, render(skipPaths));
  if (match.kind !== MATCH.generated) return match;
  return { kind: MATCH.generated, skipPaths };
}

export function notComparedMessage(path: string, reason: string): string {
  return `${path} could not be compared with what anbase generated, because the project's biome failed: ${reason}`;
}

export async function readEntry(ctx: Ctx): Promise<string | undefined> {
  if (!(await ctx.exists(ENTRY_PATH))) return undefined;
  return await ctx.read(ENTRY_PATH);
}

/** The first check set `match` reads as generated or failed on; else edited. */
async function matchAnyChecks<M extends { kind: string }>(
  match: (checks: Checks) => Promise<M>,
): Promise<M | typeof EDITED> {
  for (const checks of CHECK_SETS) {
    const result = await match(checks);
    if (result.kind !== MATCH.edited) return result;
  }
  return EDITED;
}

export function matchSharedEntry(ctx: Ctx, entry: string): Promise<Match> {
  return matchAnyChecks((checks) =>
    matchGenerated(ctx, ENTRY_PATH, entry, sharedEntryFile(ctx.scope, checks)),
  );
}

export function matchInlineEntry(ctx: Ctx, entry: string): Promise<ListMatch> {
  return matchAnyChecks((checks) =>
    matchWithList(ctx, ENTRY_PATH, entry, (skipPaths) =>
      entryFile(ctx.scope, skipPaths, checks),
    ),
  );
}

export function warnUntouched(ctx: Ctx, path: string, match: Match): void {
  if (match.kind === MATCH.failed) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_NOT_COMPARED,
      `${notComparedMessage(path, match.reason)}; leaving it untouched.`,
    );
    return;
  }
  warn(
    ctx,
    MODULE_WARNING_CODE.EDIT_KEPT,
    `${path} has local changes; leaving it untouched.`,
  );
}
