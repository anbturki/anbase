import { type Manifest, prompts } from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { VALUE_FLAG } from "../commands/flags";
import { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, flagSpelling } from "../contract/spelling";
import {
  CHECK_RESULT,
  type CheckResult,
  credentialCheck,
  type HttpFetch,
} from "./credentials";
import { ENV_FILE, type EnvFile, unwritable } from "./env-file";
import {
  groupInputs,
  SETUP_GROUPS,
  SETUP_SECRETS,
  type SetupGroup,
  type SetupInput,
} from "./inputs";
import type { Environment } from "./shell-env";

export const GROUP_STATUSES = ["set", "kept", "skipped"] as const;
export type GroupStatus = (typeof GROUP_STATUSES)[number];
export const GROUP_STATUS = {
  set: "set",
  kept: "kept",
  skipped: "skipped",
} as const satisfies Record<GroupStatus, GroupStatus>;

export type GroupResult = {
  title: string;
  status: GroupStatus;
  /** The provider accepted the credentials in this run. */
  checked: boolean;
};

export interface ValueSources {
  /** `--set` values by name. */
  readonly flags: ReadonlyMap<string, string>;
  readonly environment: Environment;
  readonly skipChecks: boolean;
  readonly http: HttpFetch;
}

const SET = flagSpelling(VALUE_FLAG.set);
const SKIP_CHECKS = flagSpelling(BOOLEAN_FLAG.skipChecks);
const SETUP = cliLine(CLI_COMMAND.setup);

function refusedFlag(message: string): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message,
    param: SET,
  });
}

/** `--set NAME=value` pairs, refusing a secret and a name setup does not ask for. */
export function parseSet(pairs: readonly string[]): Map<string, string> {
  const inputs = SETUP_GROUPS.flatMap(groupInputs);
  const open = [
    ...new Set(inputs.filter((input) => !input.secret).map(({ key }) => key)),
  ];
  const secrets = [...inputs.filter((input) => input.secret), ...SETUP_SECRETS];
  const values = new Map<string, string>();
  for (const pair of pairs) {
    const at = pair.indexOf("=");
    const key = at === -1 ? pair : pair.slice(0, at);
    if (secrets.some((secret) => secret.key === key)) {
      throw refusedFlag(
        `${SET} does not take ${key}, which is a secret: a command line stays in the shell's history. Put it in the environment as ${key} instead.`,
      );
    }
    if (at === -1 || !open.includes(key)) {
      throw refusedFlag(
        `${SET} takes NAME=value, where NAME is one of ${open.join(", ")}.`,
      );
    }
    values.set(key, pair.slice(at + 1));
  }
  return values;
}

function problemWith(input: SetupInput, value: string): string | undefined {
  const { format } = input;
  if (format !== undefined && !format.pattern.test(value)) {
    return `${input.key} must be ${format.name}.`;
  }
  return unwritableProblem(input.key, value);
}

function unwritableProblem(key: string, value: string): string | undefined {
  const reason = unwritable(value);
  if (reason === undefined) return undefined;
  return `${key} ${reason}; write it in ${ENV_FILE} by hand.`;
}

function invalidValue(key: string, message: string): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message,
    param: key,
  });
}

function givenValue(input: SetupInput, sources: ValueSources): string {
  const flag = sources.flags.get(input.key);
  const value = (flag ?? sources.environment[input.key] ?? "").trim();
  if (value === "") return "";
  const problem = problemWith(input, value);
  if (problem === undefined) return value;
  throw invalidValue(input.key, problem);
}

async function askFor(
  input: SetupInput,
  skippable: boolean,
  cwd: string,
): Promise<string> {
  const question = {
    message: input.message,
    validate(value: string) {
      const typed = value.trim();
      if (typed !== "") return problemWith(input, typed);
      return skippable ? undefined : `${input.key} is needed here.`;
    },
    flag: input.secret
      ? `${input.key} in the environment`
      : `${SET} ${input.key}=<value>`,
    unattended: skippable ? "" : undefined,
    usage: SETUP,
    cwd,
  };
  const answer = input.secret
    ? await prompts.password(question)
    : await prompts.text(question);
  return answer.trim();
}

const NEXT = { retry: "retry", goOn: "go-on" } as const;

/** Asks the provider until it answers or the person goes on without; true once accepted. */
async function verified(
  group: SetupGroup,
  values: Readonly<Record<string, string>>,
  sources: ValueSources,
  cwd: string,
): Promise<boolean> {
  if (sources.skipChecks || group.provider === undefined) return false;
  const provider = credentialCheck(group.provider);
  let result: CheckResult = await provider.check(values, sources.http);
  while (result === CHECK_RESULT.unreachable) {
    const next = await prompts.select({
      message: `${provider.name} could not be reached to check these values.`,
      options: [
        { value: NEXT.retry, label: "Try again" },
        { value: NEXT.goOn, label: "Go on without checking" },
      ],
      flag: SKIP_CHECKS,
      usage: `${SETUP} ${SKIP_CHECKS}`,
      cwd,
    });
    if (next === NEXT.goOn) return false;
    result = await provider.check(values, sources.http);
  }
  if (result === CHECK_RESULT.accepted) return true;
  const names = Object.keys(values).join(", ");
  throw new CliError({
    code: CLI_ERROR_CODE.CHECK_FAILED,
    message: `${provider.name} refused these credentials (${names}). Nothing was written.`,
    hint: `Copy them from ${provider.name} again and re-run ${SETUP}.`,
  });
}

async function fillGroup(
  group: SetupGroup,
  env: EnvFile,
  sources: ValueSources,
  cwd: string,
): Promise<GroupResult> {
  const { title } = group;
  const inputs = groupInputs(group);
  const needed = inputs.filter((input) => input.optional !== true);
  if (needed.every((input) => env.get(input.key) !== "")) {
    return { title, status: GROUP_STATUS.kept, checked: false };
  }
  const values: Record<string, string> = {};
  // Values .env already had, and an account ID exported for other tools, do
  // not say the person wants this feature, so the next one may be skipped.
  let wanted = false;
  for (const input of inputs) {
    const optional = input.optional === true;
    const kept = env.get(input.key);
    const given = kept || givenValue(input, sources);
    const value = given || (await askFor(input, optional || !wanted, cwd));
    if (value === "" && !optional) {
      return { title, status: GROUP_STATUS.skipped, checked: false };
    }
    if (value === "") continue;
    values[input.key] = value;
    const chosen = given === "" || sources.flags.has(input.key);
    if (kept === "" && (chosen || input === group.lead)) wanted = true;
  }
  const checked = await verified(group, values, sources, cwd);
  for (const [key, value] of Object.entries(values)) env.fill(key, value);
  return { title, status: GROUP_STATUS.set, checked };
}

/** Turns the group's feature on, or says which existing value keeps it off. */
function enableGroup(group: SetupGroup, env: EnvFile): string[] {
  const kept: string[] = [];
  for (const [key, value] of Object.entries(group.enables ?? {})) {
    if (env.enable(key, value)) continue;
    kept.push(
      `${ENV_FILE} keeps ${key}=${env.get(key)}, so ${group.title} stays off; set ${key}=${value} there to turn it on.`,
    );
  }
  return kept;
}

export interface CollectedValues {
  readonly groups: readonly GroupResult[];
  readonly warnings: readonly string[];
}

/** Fills `env` with generated secrets and the values given, asked for and checked; nothing is written yet. */
export async function collectValues(
  manifest: Manifest,
  env: EnvFile,
  sources: ValueSources,
  cwd: string,
): Promise<CollectedValues> {
  const groups: GroupResult[] = [];
  const warnings: string[] = [];
  for (const group of SETUP_GROUPS) {
    if (!group.applies(manifest, env)) continue;
    const result = await fillGroup(group, env, sources, cwd);
    groups.push(result);
    if (result.status === GROUP_STATUS.set) {
      warnings.push(...enableGroup(group, env));
    }
  }
  for (const secret of SETUP_SECRETS) {
    if (!secret.applies(manifest)) continue;
    if (env.get(secret.key) !== "") continue;
    const given = sources.environment[secret.key] ?? "";
    const problem = unwritableProblem(secret.key, given);
    if (problem !== undefined) throw invalidValue(secret.key, problem);
    env.fill(secret.key, given === "" ? secret.generate() : given);
  }
  return { groups, warnings };
}
