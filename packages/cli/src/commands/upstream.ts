import { join } from "node:path";
import type { EjectedEntry } from "@anbase/scaffold";
import { colors } from "../colors";
import type { CliNextStep } from "../contract/cli-error";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, flagSpelling } from "../contract/spelling";
import {
  EJECT_DEFAULTS,
  UPSTREAM_DELIVERIES,
  type UpstreamDelivery,
} from "../eject/constants";
import { EjectInputError } from "../eject/errors";
import { EJECT_FLAG } from "../eject/flags";
import { assertBranchName } from "../eject/git";
import {
  assertGithubHost,
  assertGithubRepo,
  gitHostOf,
  githubRepoOf,
  hasControlCharacter,
  pickOne,
  pushUrlFor,
  renderTemplate,
  resolvePackageName,
  shortName,
} from "../eject/names";
import { type EjectOutput, outputFor } from "../eject/output";
import { patchHash, stageLocalCopy } from "../eject/patch";
import {
  changedFiles,
  NEXT_STEP,
  type PatchSummary,
  patchSummary,
} from "../eject/result";
import { type CommandRunner, defaultRunner, withEnv } from "../eject/run";
import { createPackageSource, type SourceCheckout } from "../eject/source";
import { ejectedEntry, requireManifest } from "../eject/state";
import {
  createUpstreamDelivery,
  type UpstreamChange,
  type UpstreamConfig,
  type UpstreamDeliveryPort,
  type UpstreamPlanStep,
  type UpstreamTarget,
} from "../eject/upstream";
import { GH_HOST_ENV } from "../eject/upstream/config";
import { createWorkspaceManager } from "../eject/workspace-manager";
import { withOutputOnStderr } from "../results/command-io";
import {
  DEFAULT_DETAIL_LEVEL,
  DETAIL_LEVELS,
  type DetailLevel,
  VALUE_FLAG,
} from "./flags";

export const UPSTREAM_COMMAND = CLI_COMMAND.upstream;

export interface UpstreamOptions {
  packageName: string | undefined;
  cwd: string;
  delivery?: string;
  upstreamRepo?: string;
  pushRepo?: string;
  baseBranch?: string;
  branch?: string;
  title?: string;
  body?: string;
  patchDir?: string;
  patchFile?: string;
  githubHost?: string;
  /** `full` adds the patch text to the --json result; `summary` (the default) reports its files and size. */
  detail?: string;
  dryRun: boolean;
  /** Test seam: runs git and gh. */
  run?: CommandRunner;
}

interface ConfigInput {
  opts: UpstreamOptions;
  run: CommandRunner;
  name: string;
  entry: EjectedEntry;
  patch: string;
}

/** The GitHub repository the change goes to: the flag, else the one the copy came from, else anbase's. */
function upstreamRepoFor(
  opts: UpstreamOptions,
  entry: EjectedEntry,
  host: string,
): string {
  const repo =
    opts.upstreamRepo ??
    githubRepoOf(entry.repo, host) ??
    EJECT_DEFAULTS.upstreamRepo;
  assertGithubRepo(flagSpelling(EJECT_FLAG.upstreamRepo), repo);
  return repo;
}

function patchFileName(template: string, vars: TemplateVars): string {
  const flag = flagSpelling(EJECT_FLAG.patchFile);
  const file = renderTemplate(flag, template, vars);
  const isPlainName =
    file !== "" &&
    !file.includes("/") &&
    !file.includes("\\") &&
    !file.startsWith(".") &&
    !hasControlCharacter(file);
  if (!isPlainName) {
    throw new EjectInputError(
      `${flag} must render to a file name with no directory, not "${file}".`,
    );
  }
  return file;
}

type TemplateVars = Parameters<typeof renderTemplate>[2];

/** gh reads the host from GH_HOST when the repository flag alone does not name one. */
function ghRunner(run: CommandRunner, host: string): CommandRunner {
  if (host === EJECT_DEFAULTS.githubHost) return run;
  return withEnv(run, { [GH_HOST_ENV]: host });
}

async function upstreamConfig(input: ConfigInput): Promise<UpstreamConfig> {
  const { opts, run, name, entry, patch } = input;
  const host =
    opts.githubHost ?? gitHostOf(entry.repo) ?? EJECT_DEFAULTS.githubHost;
  assertGithubHost(flagSpelling(EJECT_FLAG.githubHost), host);
  const repo = upstreamRepoFor(opts, entry, host);
  const pushRepo = opts.pushRepo ?? repo;
  assertGithubRepo(flagSpelling(EJECT_FLAG.pushRepo), pushRepo);
  const vars = {
    package: name,
    name: shortName(name),
    version: entry.version,
    ref: entry.gitRef,
    patch: patchHash(patch, EJECT_DEFAULTS.patchHashLength),
  };
  const render = (flag: string, given: string | undefined, fallback: string) =>
    renderTemplate(flagSpelling(flag), given ?? fallback, vars);
  const branch = render(EJECT_FLAG.branch, opts.branch, EJECT_DEFAULTS.branch);
  const baseBranch = opts.baseBranch ?? EJECT_DEFAULTS.baseBranch;
  await assertBranchName(run, flagSpelling(EJECT_FLAG.branch), branch);
  await assertBranchName(run, flagSpelling(EJECT_FLAG.baseBranch), baseBranch);
  return {
    run,
    ghRun: ghRunner(run, host),
    cwd: opts.cwd,
    repo,
    pushRepo,
    pushUrl: pushUrlFor(entry.repo, pushRepo, host),
    baseBranch,
    branch,
    title: render(EJECT_FLAG.title, opts.title, EJECT_DEFAULTS.title),
    body: render(EJECT_FLAG.body, opts.body, EJECT_DEFAULTS.body),
    patchDir: opts.patchDir ?? EJECT_DEFAULTS.patchDir,
    patchFile: patchFileName(opts.patchFile ?? EJECT_DEFAULTS.patchFile, vars),
    issueBodyLimit: EJECT_DEFAULTS.issueBodyLimit,
  };
}

/** What `anbase upstream --json` returns. `noop`: the copy holds no change, so nothing else is set. */
export type UpstreamData = {
  package: string;
  version: string;
  noop?: true;
  delivery?: UpstreamDelivery;
  target?: UpstreamTarget;
  commands?: UpstreamPlanStep[];
  patch?: PatchSummary;
  /** Where the change went: the pull request or issue URL, or the patch path. */
  delivered?: string;
  dryRun: boolean;
  next: CliNextStep[];
};

interface UpstreamRequest {
  name: string;
  kind: UpstreamDelivery;
  detail: DetailLevel;
  entry: EjectedEntry;
}

/** Every flag resolved against the defaults table, and the ejected entry, before anything is fetched. */
async function readRequest(opts: UpstreamOptions): Promise<UpstreamRequest> {
  const name = resolvePackageName(opts.packageName);
  const kind = pickOne(
    EJECT_FLAG.delivery,
    UPSTREAM_DELIVERIES,
    opts.delivery,
    EJECT_DEFAULTS.delivery,
  );
  const detail = pickOne(
    VALUE_FLAG.detail,
    DETAIL_LEVELS,
    opts.detail,
    DEFAULT_DETAIL_LEVEL,
  );
  const manifest = await requireManifest(opts.cwd);
  const entry = await ejectedEntry(opts.cwd, manifest, name);
  return { name, kind, detail, entry };
}

interface PlannedUpstream {
  data: Omit<UpstreamData, "next">;
  delivery: UpstreamDeliveryPort;
  change: UpstreamChange;
}

async function planUpstream(
  input: ConfigInput & { request: UpstreamRequest; checkout: SourceCheckout },
): Promise<PlannedUpstream> {
  const { opts, name, entry, patch, request, checkout } = input;
  const delivery = createUpstreamDelivery(
    request.kind,
    await upstreamConfig(input),
  );
  const change = { packageName: name, version: entry.version, checkout, patch };
  const commands = delivery.plan(change);
  const files = changedFiles(patch, checkout.subpath, entry.dir);
  const data = {
    package: name,
    version: entry.version,
    dryRun: opts.dryRun,
    delivery: request.kind,
    target: delivery.target,
    commands,
    patch: patchSummary(patch, files, request.detail),
  };
  return { data, delivery, change };
}

function printDryRun(out: EjectOutput, planned: PlannedUpstream): void {
  out.log(planned.change.patch);
  for (const { command } of planned.data.commands ?? []) {
    out.log(`  ${command}`);
  }
  out.log(colors.dim("Dry run: nothing delivered."));
}

async function deliverUpstream(
  out: EjectOutput,
  planned: PlannedUpstream,
  cwd: string,
): Promise<UpstreamData> {
  const { data, delivery, change } = planned;
  const where = await delivery.deliver(change);
  out.log(colors.green("Done."), `${data.delivery}: ${where}`);
  out.log(
    colors.dim(
      `Keep working on the copy; once a release holds the change, run ${cliLine(CLI_COMMAND.reattach, data.package)}.`,
    ),
  );
  const next = [NEXT_STEP.reattach(data.package, cwd)];
  return { ...data, delivered: where, next };
}

function noChanges(
  out: EjectOutput,
  { name, entry }: UpstreamRequest,
  dryRun: boolean,
): UpstreamData {
  out.log(
    colors.yellow("noop"),
    `${entry.dir} has no changes from ${name}@${entry.version}.`,
  );
  return {
    package: name,
    version: entry.version,
    dryRun,
    noop: true,
    next: [],
  };
}

async function upstream(
  opts: UpstreamOptions,
  run: CommandRunner,
  io: CommandIo,
): Promise<UpstreamData> {
  const out = outputFor(io);
  const request = await readRequest(opts);
  const { name, entry } = request;
  const manager = createWorkspaceManager(entry.manager, opts.cwd, run);
  const source = createPackageSource(entry.source, entry.repo, run);
  const checkout = await source.atCommit(name, entry.gitRef);
  try {
    const patch = await stageLocalCopy({
      run,
      manager,
      checkout,
      localDir: join(opts.cwd, entry.dir),
      mode: entry.exports,
    });
    if (patch === "") return noChanges(out, request, opts.dryRun);
    const planned = await planUpstream({
      opts,
      run,
      name,
      entry,
      patch,
      request,
      checkout,
    });
    if (!opts.dryRun) return await deliverUpstream(out, planned, opts.cwd);
    printDryRun(out, planned);
    return { ...planned.data, next: [] };
  } finally {
    await checkout.dispose();
  }
}

/** Throws a typed error for a refusal; under --json it prints nothing and returns the plan as data. */
export async function upstreamCommand(
  opts: UpstreamOptions,
  io: CommandIo,
): Promise<CommandOutcome<UpstreamData>> {
  const base = opts.run ?? defaultRunner;
  const run = io.json ? withOutputOnStderr(base) : base;
  return { data: await upstream(opts, run, io) };
}
