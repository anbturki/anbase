/** A refusal the user can act on: the CLI prints the message and exits 1, with nothing written. */
export class EjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EjectError";
  }
}

/** A flag value or package name that is not one eject, upstream or reattach accepts. */
export class EjectInputError extends EjectError {
  constructor(message: string) {
    super(message);
    this.name = "EjectInputError";
  }
}

/** The anbase repository has no tag for the version, so its source cannot be read. */
export class ReleaseTagMissingError extends EjectError {
  constructor(
    readonly tag: string,
    readonly repo: string,
  ) {
    super(
      `${repo} has no tag ${tag}, so the source of that version cannot be read. Published versions are tagged <package>@<version>; ask the anbase maintainers to tag it (in anbase: bun run tags:backfill --apply, then git push --tags), or pass --source local-checkout --repo <path to an anbase clone>.`,
    );
    this.name = "ReleaseTagMissingError";
  }
}

/** Eject failed and putting the project back failed too; the message leads with the first failure. */
export class EjectRollbackError extends EjectError {
  constructor(
    readonly original: unknown,
    readonly undo: unknown,
    lockfile: string,
  ) {
    super(
      `${messageOf(original)}. Undoing the eject also failed (${messageOf(undo)}): check package.json and ${lockfile}, then run the install again.`,
    );
    this.name = "EjectRollbackError";
    this.cause = original;
  }
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** A git or gh command failed; `detail` is its own error output. */
export class EjectCommandError extends EjectError {
  constructor(
    readonly step: string,
    readonly detail: string,
  ) {
    super(`${step} failed: ${detail.trim() || "no error output"}`);
    this.name = "EjectCommandError";
  }
}
