import type { Logger } from "@anbase/logger";

export interface MigrationGuardOptions {
  pending: () => Promise<number>;
  logger: Logger;
  exit: (code: number) => void;
}

/**
 * Refuses to let the caller continue on real drift (pending migrations the
 * database has not applied yet), but tolerates the database being
 * unreachable - an unreachable database is not evidence of drift, and this
 * check should not be why startup fails. `exit` is called rather than
 * assumed to terminate the process, so an injected non-terminating `exit`
 * (as in a test) still gets an explicit `return` afterward.
 */
export async function refuseIfDatabaseBehind(
  options: MigrationGuardOptions,
): Promise<void> {
  let pendingCount: number;
  try {
    pendingCount = await options.pending();
  } catch (err) {
    options.logger.warn(
      { err },
      "could not check for pending migrations; continuing without the check",
    );
    return;
  }

  if (pendingCount <= 0) return;

  options.logger.error(
    { pendingCount },
    "refusing to continue: the database has pending migrations",
  );
  options.exit(1);
  return;
}
