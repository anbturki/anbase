// Declared as the project's packageManager and used as the dev image's tag:
// the image's Bun must read the lockfile the host's Bun wrote, and Bun 1.3
// cannot parse the lockfileVersion 2 that Bun 1.4 writes.
export const BUN_VERSION = "1.4.2";

export const TYPECHECK_SCRIPT_NAME = "typecheck";

/** Every workspace's `typecheck` script, alone or after a generation step. */
export const TYPECHECK_SCRIPT = "tsc --noEmit";
