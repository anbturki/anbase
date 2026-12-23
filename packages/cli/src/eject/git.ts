import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EjectCommandError,
  EjectInputError,
  ReleaseTagMissingError,
} from "./errors";
import { type CommandRunner, runQuiet } from "./run";

const GIT = "git";
const REMOTE = "origin";
const TEMP_PREFIX = "anbase-eject-";

/** A throwaway repository holding one commit of the anbase repo, with only one package checked out. */
export interface Checkout {
  /** The repository root: `packages/<name>` under it holds the package. */
  root: string;
  /** The commit checked out. */
  commit: string;
  dispose(): Promise<void>;
}

export interface CheckoutRequest {
  repo: string;
  /** A tag name (`@anbase/errors@0.3.2`) or a full commit id. */
  ref: string;
  /** `packages/<name>`: the only directory checked out, besides the root's own files. */
  subpath: string;
}

export function git(
  run: CommandRunner,
  step: string,
  args: readonly string[],
  cwd: string,
): Promise<string> {
  return runQuiet(run, step, GIT, args, cwd);
}

/** Whether `repo` has the tag, read with `git ls-remote` (the user's own git credentials). */
export async function tagExists(
  run: CommandRunner,
  repo: string,
  tag: string,
): Promise<boolean> {
  const out = await git(
    run,
    "Listing the anbase repository's tags",
    ["ls-remote", "--tags", "--end-of-options", repo, `refs/tags/${tag}`],
    tmpdir(),
  );
  return out.trim() !== "";
}

/**
 * A shallow, sparse fetch of one commit: `--depth 1` and `--filter=blob:none`
 * download only that commit's tree and the blobs the sparse checkout needs.
 */
export async function checkoutRef(
  run: CommandRunner,
  request: CheckoutRequest,
  opts: { isTag: boolean },
): Promise<Checkout> {
  if (opts.isTag && !(await tagExists(run, request.repo, request.ref))) {
    throw new ReleaseTagMissingError(request.ref, request.repo);
  }
  const root = await mkdtemp(join(tmpdir(), TEMP_PREFIX));
  const dispose = () => rm(root, { recursive: true, force: true });
  try {
    const fetchRef = opts.isTag ? `refs/tags/${request.ref}` : request.ref;
    const step = `Reading ${request.ref} from ${request.repo}`;
    await git(run, step, ["init", "--quiet"], root);
    await git(
      run,
      step,
      ["remote", "add", "--end-of-options", REMOTE, request.repo],
      root,
    );
    await git(run, step, ["sparse-checkout", "set", request.subpath], root);
    await git(
      run,
      step,
      [
        "fetch",
        "--quiet",
        "--depth",
        "1",
        "--filter=blob:none",
        REMOTE,
        fetchRef,
      ],
      root,
    );
    await git(
      run,
      step,
      ["checkout", "--quiet", "--detach", "FETCH_HEAD"],
      root,
    );
    const commit = await git(run, step, ["rev-parse", "HEAD"], root);
    return { root, commit: commit.trim(), dispose };
  } catch (err) {
    await dispose();
    throw err;
  }
}

/** `git add -A` of one directory, then the staged diff in the repository's own path layout. */
/**
 * The files under `dir` the project's git would commit: tracked ones plus
 * untracked ones its ignore rules let through. `null` outside a git repository.
 */
export async function committableFiles(
  run: CommandRunner,
  dir: string,
): Promise<string[] | null> {
  const step = "Listing the files the project's git would commit";
  const args = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"];
  const out = await git(run, step, args, dir).catch((err: unknown) => {
    if (err instanceof EjectCommandError) return null;
    throw err;
  });
  if (out === null) return null;
  return out.split("\0").filter((path) => path !== "");
}

export async function stagedDiff(
  run: CommandRunner,
  root: string,
  subpath: string,
): Promise<string> {
  const step = "Comparing the local copy with the anbase source";
  await git(run, step, ["add", "--all", "--", subpath], root);
  return git(run, step, [...PORTABLE_DIFF, "--cached"], root);
}

/** Pins every diff setting a user's git config could change, so `git apply` reads the patch anywhere. */
export const PORTABLE_DIFF = [
  "diff",
  "--binary",
  "--no-color",
  "--no-ext-diff",
  "--no-renames",
  "--src-prefix=a/",
  "--dst-prefix=b/",
] as const;

/** Refuses a name `git check-ref-format --branch` rejects, or one that would read as an option. */
export async function assertBranchName(
  run: CommandRunner,
  flag: string,
  branch: string,
): Promise<void> {
  const refused = new EjectInputError(
    `${flag} must be a valid git branch name, not "${branch}".`,
  );
  if (branch.startsWith("-")) throw refused;
  try {
    await git(
      run,
      "Checking the branch name",
      ["check-ref-format", "--branch", branch],
      tmpdir(),
    );
  } catch (err) {
    if (err instanceof EjectCommandError) throw refused;
    throw err;
  }
}
