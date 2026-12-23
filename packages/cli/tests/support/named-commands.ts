import type { AnswerableModule } from "../../src/answers";
import {
  acceptedFlags,
  COMMAND_FLAGS,
  GLOBAL_FLAG_TABLE,
} from "../../src/commands/accepted-flags";
import { VALUE_FLAG } from "../../src/commands/flags";
import { CLI_COMMANDS, type CliCommand } from "../../src/contract/commands";
import { CLI_BIN } from "../../src/contract/spelling";
import { findBuiltInModule } from "../../src/discovery";

const KNOWN_FLAGS = new Set([
  ...Object.values(COMMAND_FLAGS).flatMap((table) => Object.keys(table)),
  ...Object.keys(GLOBAL_FLAG_TABLE),
]);
const GLOBAL_FLAGS = Object.keys(GLOBAL_FLAG_TABLE);

/** `anbase <word>` as a command, not a conflict marker (`>>>>>>> anbase`) or part of a name. */
const COMMAND_WORD = new RegExp(
  `(?<![>\\w.@/-]|>{7} )${CLI_BIN} ([a-z][a-z-]*)`,
  "g",
);
const FLAG = /(?<![\w-])--([a-z][a-z-]*)/g;
/** `--answer <module>.<key>=`, where both are literal (no `<placeholder>`). */
const ANSWER = new RegExp(
  `--${VALUE_FLAG.answer}[ =]([a-z][a-z-]*)\\.([A-Za-z][A-Za-z0-9]*)=`,
  "g",
);

interface Named {
  readonly word: string;
  readonly at: number;
}

function isCommand(word: string): word is CliCommand {
  return CLI_COMMANDS.some((command) => command === word);
}

function commandsIn(text: string): Named[] {
  return [...text.matchAll(COMMAND_WORD)].map((match) => ({
    word: match[1] ?? "",
    at: match.index ?? 0,
  }));
}

/** The command written closest to a flag, before or after it. */
function nearestCommand(
  commands: readonly Named[],
  at: number,
): Named | undefined {
  let nearest: Named | undefined;
  for (const command of commands) {
    const closer =
      nearest === undefined ||
      Math.abs(command.at - at) < Math.abs(nearest.at - at);
    if (closer) nearest = command;
  }
  return nearest;
}

/** Every flag in `text` that no command accepts. */
export function unknownFlags(text: string): string[] {
  const problems: string[] = [];
  for (const match of text.matchAll(FLAG)) {
    const flag = match[1] ?? "";
    if (!KNOWN_FLAGS.has(flag)) problems.push(`--${flag} is no flag`);
  }
  return problems;
}

function unknownAnswers(text: string): string[] {
  const problems: string[] = [];
  for (const match of text.matchAll(ANSWER)) {
    const [, id = "", key = ""] = match;
    const module: AnswerableModule | undefined = findBuiltInModule(id);
    if (module === undefined) {
      problems.push(`${id} is no built-in module`);
      continue;
    }
    if (!Object.hasOwn(module.answerSpecs ?? {}, key)) {
      problems.push(`${id}.${key} is no answer`);
    }
  }
  return problems;
}

/**
 * Every command `text` names that the CLI does not have, every flag no
 * command accepts, every flag the command written nearest to it does not
 * accept, and every `--answer <module>.<key>` whose module has no such answer.
 */
export function unknownNames(text: string): string[] {
  const problems = unknownFlags(text);
  const commands = commandsIn(text);
  for (const { word } of commands) {
    if (!isCommand(word)) problems.push(`${CLI_BIN} ${word} is no command`);
  }
  for (const match of text.matchAll(FLAG)) {
    const flag = match[1] ?? "";
    const nearest = nearestCommand(commands, match.index ?? 0);
    if (nearest === undefined || !isCommand(nearest.word)) continue;
    const accepted = [...acceptedFlags(nearest.word), ...GLOBAL_FLAGS];
    if (KNOWN_FLAGS.has(flag) && !accepted.includes(flag)) {
      problems.push(`${CLI_BIN} ${nearest.word} does not accept --${flag}`);
    }
  }
  return [...problems, ...unknownAnswers(text)];
}
