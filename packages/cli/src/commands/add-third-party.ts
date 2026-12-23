import { type Module, prompts } from "@anbase/scaffold";
import { installCommand } from "../bumps";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { confirmedByYes, YES_FLAG } from "../contract/prompt-mode";
import { cliLine } from "../contract/spelling";
import {
  CONFIG_FILE,
  importModulePackage,
  listModuleCandidates,
  listRegisteredPackages,
  type ModuleCandidate,
} from "../discovery";
import { printable } from "../printable";
import { printedFailure } from "../results/command-io";
import { labelledFailure } from "../results/json-io";

export const THIRD_PARTY_STATUS = {
  found: "found",
  unknown: "unknown",
  stopped: "stopped",
} as const;

export interface ThirdPartyTarget {
  module: Module;
  packageName: string;
  /** `true` when `anbase.config.ts` does not list the package yet. */
  register: boolean;
}

export type ThirdPartyResult =
  | { status: typeof THIRD_PARTY_STATUS.found; target: ThirdPartyTarget }
  | {
      status: typeof THIRD_PARTY_STATUS.unknown;
      unregistered: readonly ModuleCandidate[];
    }
  | { status: typeof THIRD_PARTY_STATUS.stopped; failure: CliError };

export interface ThirdPartyInput {
  packageName: string;
  cwd: string;
  yes: boolean;
  /** Modules already loaded; a package whose id collides with one is refused. */
  known: readonly Module[];
  io: CommandIo;
}

function stopped(failure: CliError): ThirdPartyResult {
  return { status: THIRD_PARTY_STATUS.stopped, failure };
}

/**
 * Look `packageName` up among the installed packages carrying the module
 * keyword and, once the user confirms, import it. Nothing is imported
 * before the confirmation, and a package the root `package.json` does not
 * declare (a hoisted transitive install) is refused.
 */
export async function resolveThirdPartyTarget(
  input: ThirdPartyInput,
): Promise<ThirdPartyResult> {
  const registered = new Set(await listRegisteredPackages(input.cwd));
  const candidates = await listModuleCandidates(input.cwd);
  const candidate = candidates.find((c) => c.name === input.packageName);
  if (!candidate) {
    return {
      status: THIRD_PARTY_STATUS.unknown,
      unregistered: candidates.filter((c) => !registered.has(c.name)),
    };
  }
  if (registered.has(candidate.name)) {
    const module = await importModulePackage(candidate.name, input.cwd);
    return {
      status: THIRD_PARTY_STATUS.found,
      target: { module, packageName: candidate.name, register: false },
    };
  }
  if (!candidate.declaredIn)
    return stopped(undeclaredFailure(input, candidate));
  const declined = await trustRefusal(input, candidate);
  if (declined) return stopped(declined);
  return await importTrusted(input, candidate);
}

function undeclaredFailure(
  input: ThirdPartyInput,
  candidate: ModuleCandidate,
): CliError {
  return labelledFailure(
    input.io,
    {
      code: CLI_ERROR_CODE.UNKNOWN_MODULE,
      message: `"${printable(candidate.name)}" is installed but not declared in ${input.cwd}/package.json (it arrived as a dependency of another package).`,
    },
    [
      `Declare it first if you mean to use it: ${installCommand({ workspace: ".", dev: true, specs: [candidate.name] })}`,
    ],
  );
}

/** Shows what registering runs and asks; the failure when the user says no. */
async function trustRefusal(
  input: ThirdPartyInput,
  candidate: ModuleCandidate,
): Promise<CliError | undefined> {
  if (!input.io.json) prompts.note(trustNote(candidate), "Third-party module");
  if (input.yes) return undefined;
  const ok = await prompts.confirm({
    message: `Trust ${candidate.name} and register it in ${CONFIG_FILE}?`,
    initialValue: false,
    ...confirmedByYes(
      cliLine(CLI_COMMAND.add, "<package>", YES_FLAG),
      input.cwd,
    ),
  });
  if (ok) return undefined;
  const message = "Cancelled. Nothing was imported or written.";
  return printedFailure(
    input.io,
    { code: CLI_ERROR_CODE.DECLINED, message },
    () => prompts.outro(colors.yellow(message)),
  );
}

async function importTrusted(
  input: ThirdPartyInput,
  candidate: ModuleCandidate,
): Promise<ThirdPartyResult> {
  let module: Module;
  try {
    module = await importModulePackage(candidate.name, input.cwd);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return stopped(
      labelledFailure(input.io, {
        code: CLI_ERROR_CODE.MODULE_INVALID,
        message,
        cause: err,
      }),
    );
  }
  if (input.known.some((m) => m.id === module.id)) {
    return stopped(
      labelledFailure(input.io, {
        code: CLI_ERROR_CODE.MODULE_INVALID,
        message: `"${printable(candidate.name)}" declares module id "${printable(module.id)}", which is already taken; it was not registered.`,
      }),
    );
  }
  return {
    status: THIRD_PARTY_STATUS.found,
    target: { module, packageName: candidate.name, register: true },
  };
}

function trustNote(candidate: ModuleCandidate): string {
  const scripts = candidate.installScripts.length
    ? colors.yellow(candidate.installScripts.join(", "))
    : "none";
  return [
    `Package:          ${colors.cyan(printable(candidate.name))} ${colors.dim(`v${printable(candidate.version)}`)}`,
    `Declared in:      package.json ${candidate.declaredIn}`,
    `Install scripts:  ${scripts}`,
    "",
    `Registering it adds it to ${CONFIG_FILE}. From then on every anbase`,
    "command that loads modules imports this package and runs its code.",
    "Continue only if you trust its author and the installed version.",
  ].join("\n");
}
