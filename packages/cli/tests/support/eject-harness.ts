import { afterEach, beforeEach, mock, spyOn } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { PackageJson } from "@anbase/scaffold";
import { colors } from "../../src/colors";
import { type EjectData, ejectCommand } from "../../src/commands/eject";
import {
  type ReattachData,
  reattachCommand,
} from "../../src/commands/reattach";
import {
  type UpstreamData,
  upstreamCommand,
} from "../../src/commands/upstream";
import { CliError } from "../../src/contract/cli-error";
import type {
  CommandIo,
  CommandOutcome,
} from "../../src/contract/command-outcome";
import type { EnvelopeData } from "../../src/contract/envelope";
import { printError } from "../../src/eject/state";
import {
  COPY_DIR,
  createProject,
  createUpstream,
  PKG,
  type Recorded,
  recordingRunner,
  SOURCE,
  tempRoot,
  useGitIdentity,
  writeText,
} from "./eject-fixture";

export const EDITED = SOURCE.replace(
  "return error.message;",
  'return "[app] " + error.message;',
);

type EjectArgs = Partial<Parameters<typeof ejectCommand>[0]>;
type UpstreamArgs = Partial<Parameters<typeof upstreamCommand>[0]>;
type ReattachArgs = Partial<Parameters<typeof reattachCommand>[0]>;

const HUMAN: CommandIo = { json: false };
const JSON_IO: CommandIo = { json: true };

/** A human run's exit code, as the commands returned it before they returned outcomes: every refusal is 1. */
async function humanExit<T extends EnvelopeData>(
  outcome: Promise<CommandOutcome<T>>,
): Promise<number> {
  try {
    const { failure } = await outcome;
    return failure === undefined ? 0 : failure.exit;
  } catch (err) {
    if (!(err instanceof CliError)) return printError(err);
    console.error(colors.red("error"), err.message);
    return 1;
  }
}

export interface EjectHarness {
  root: string;
  repo: string;
  cwd: string;
  recorded: Recorded;
  printed: string[];
  output(): string;
  readJson(path: string): PackageJson;
  editCopy(): void;
  eject(extra?: EjectArgs): Promise<number>;
  upstream(extra?: UpstreamArgs): Promise<number>;
  reattach(extra?: ReattachArgs): Promise<number>;
  ejectJson(extra?: EjectArgs): Promise<CommandOutcome<EjectData>>;
  upstreamJson(extra?: UpstreamArgs): Promise<CommandOutcome<UpstreamData>>;
  reattachJson(extra?: ReattachArgs): Promise<CommandOutcome<ReattachData>>;
}

/** A fake anbase repository and a consumer project per test, with console output captured. */
export function useEjectHarness(): EjectHarness {
  const runEject = (extra: EjectArgs, io: CommandIo) =>
    ejectCommand(
      {
        packageName: "errors",
        cwd: h.cwd,
        source: "local-checkout",
        repo: h.repo,
        pin: true,
        install: true,
        dryRun: false,
        run: h.recorded.runner,
        ...extra,
      },
      io,
    );
  const runUpstream = (extra: UpstreamArgs, io: CommandIo) =>
    upstreamCommand(
      {
        packageName: PKG,
        cwd: h.cwd,
        dryRun: false,
        run: h.recorded.runner,
        ...extra,
      },
      io,
    );
  const runReattach = (extra: ReattachArgs, io: CommandIo) =>
    reattachCommand(
      {
        packageName: PKG,
        cwd: h.cwd,
        force: false,
        dryRun: false,
        run: h.recorded.runner,
        ...extra,
      },
      io,
    );
  const h: EjectHarness = {
    root: "",
    repo: "",
    cwd: "",
    recorded: recordingRunner(),
    printed: [],
    output: () => h.printed.join("\n"),
    readJson: (path) => JSON.parse(readFileSync(join(h.cwd, path), "utf8")),
    editCopy: () => writeText(join(h.cwd, COPY_DIR, "src/index.ts"), EDITED),
    eject: (extra = {}) => humanExit(runEject(extra, HUMAN)),
    upstream: (extra = {}) => humanExit(runUpstream(extra, HUMAN)),
    reattach: (extra = {}) => humanExit(runReattach(extra, HUMAN)),
    ejectJson: (extra = {}) => runEject(extra, JSON_IO),
    upstreamJson: (extra = {}) => runUpstream(extra, JSON_IO),
    reattachJson: (extra = {}) => runReattach(extra, JSON_IO),
  };
  beforeEach(async () => {
    useGitIdentity();
    h.root = tempRoot();
    h.repo = await createUpstream(h.root);
    h.cwd = await createProject(h.root);
    h.recorded = recordingRunner();
    h.printed = [];
    const capture = (...parts: unknown[]) => {
      h.printed.push(parts.map(String).join(" "));
    };
    spyOn(console, "log").mockImplementation(capture);
    spyOn(console, "error").mockImplementation(capture);
  });
  afterEach(() => {
    mock.restore();
    rmSync(h.root, { recursive: true, force: true });
  });
  return h;
}
