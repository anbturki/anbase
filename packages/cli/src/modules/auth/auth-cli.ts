import { type Ctx, ExecError } from "@anbase/scaffold";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  AUTH_CLI_PACKAGE,
  BETTER_AUTH_PACKAGE,
  externalRange,
} from "./better-auth";
import { installedVersion } from "./better-auth-lockstep";

const AUTH_GENERATE_COMMAND = "bunx";

/** One `bunx <spec> generate` that exited non-zero. */
export interface AuthGenerateAttempt {
  spec: string;
  error: ExecError;
}

/** `bunx auth generate` failed at every spec anbase tried, the evaluated range last. */
export class AuthGenerateError extends Error {
  constructor(readonly attempts: readonly AuthGenerateAttempt[]) {
    super(authGenerateFailure(attempts), { cause: attempts.at(-1)?.error });
    this.name = "AuthGenerateError";
  }
}

function rangeSpec(): string {
  return `${AUTH_CLI_PACKAGE}@${externalRange(BETTER_AUTH_PACKAGE)}`;
}

function attemptLine({ spec, error }: AuthGenerateAttempt): string {
  return `${AUTH_GENERATE_COMMAND} ${spec} generate (exit ${error.exitCode})`;
}

function authGenerateFailure(attempts: readonly AuthGenerateAttempt[]): string {
  const tried = attempts.map(attemptLine).join(", then ");
  const range = rangeSpec();
  return `auth: ${tried} failed. Fix the error the auth CLI printed, or make the registry serve ${range} (bun info ${range}), then re-run the anbase command.`;
}

/**
 * The auth CLI at the better-auth version the backend has, while that is
 * inside the range anbase evaluated; the range itself otherwise, with a
 * warning, since an older `auth` on npm is a different project's CLI.
 */
export async function authCliSpec(ctx: Ctx): Promise<string> {
  const range = externalRange(BETTER_AUTH_PACKAGE);
  const installed = await installedVersion(
    ctx,
    BACKEND_DIR,
    BETTER_AUTH_PACKAGE,
  );
  if (installed === null) return rangeSpec();
  if (Bun.semver.satisfies(installed, range)) {
    return `${AUTH_CLI_PACKAGE}@${installed}`;
  }
  warn(
    ctx,
    MODULE_WARNING_CODE.AUTH_CLI_OUT_OF_RANGE,
    `auth: ${BACKEND_DIR} has ${BETTER_AUTH_PACKAGE} ${installed}, outside the range anbase runs better-auth's ${AUTH_CLI_PACKAGE} CLI at (${range}), so ${rangeSpec()} generates the schema instead of ${AUTH_CLI_PACKAGE}@${installed}; move ${BETTER_AUTH_PACKAGE} into ${range} (bun add ${BETTER_AUTH_PACKAGE}@${range} in ${BACKEND_DIR}).`,
  );
  return rangeSpec();
}

function generateArgs(spec: string, config: string, output: string): string[] {
  return [spec, "generate", "--config", config, "--output", output, "--yes"];
}

async function generateAt(
  ctx: Ctx,
  spec: string,
  config: string,
  output: string,
): Promise<AuthGenerateAttempt | undefined> {
  try {
    await ctx.exec(AUTH_GENERATE_COMMAND, generateArgs(spec, config, output), {
      cwd: ctx.cwd,
    });
    return undefined;
  } catch (error) {
    if (!(error instanceof ExecError)) throw error;
    return { spec, error };
  }
}

function warnFallback(ctx: Ctx, pinned: AuthGenerateAttempt): void {
  const range = rangeSpec();
  warn(
    ctx,
    MODULE_WARNING_CODE.AUTH_CLI_FALLBACK,
    `auth: ${attemptLine(pinned)} failed, so ${range} generated the schema instead. If the registry does not serve ${pinned.spec} yet (bun info ${pinned.spec}), regenerate the schema with it once it does.`,
  );
}

/**
 * Runs better-auth's `auth generate` at `authCliSpec`. When that pinned
 * version fails (a registry or mirror that does not serve it yet), it runs
 * once more at the evaluated range and warns; throws AuthGenerateError when
 * the last run fails.
 */
export async function runAuthGenerate(
  ctx: Ctx,
  config: string,
  output: string,
): Promise<void> {
  const pinned = await authCliSpec(ctx);
  const first = await generateAt(ctx, pinned, config, output);
  if (first === undefined) return;
  const range = rangeSpec();
  if (pinned === range) throw new AuthGenerateError([first]);
  const retried = await generateAt(ctx, range, config, output);
  if (retried !== undefined) throw new AuthGenerateError([first, retried]);
  warnFallback(ctx, first);
}
