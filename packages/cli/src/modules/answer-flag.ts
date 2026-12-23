import { BOOLEAN_FLAG } from "../argv";
import { VALUE_FLAG } from "../commands/flags";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, flagSpelling } from "../contract/spelling";
import type { BuiltInModuleId } from "../module-ids";

/** The keys an answers type declares, without the index signature most of them extend. */
export type AnswerKey<A> = Extract<
  keyof { [K in keyof A as string extends K ? never : K]: A[K] },
  string
>;

/** `<module>.<key>=<value>`, the value `--answer` takes, with `key` checked against the module's answers type. */
export function answerValue<A>(
  moduleId: BuiltInModuleId,
  key: AnswerKey<A> & string,
  value: string,
): string {
  return `${moduleId}.${key}=${value}`;
}

/** `anbase upgrade <module> --answer <module>.<key>=<value> --apply`. */
export function upgradeAnswerLine<A>(
  moduleId: BuiltInModuleId,
  key: AnswerKey<A> & string,
  value: string,
): string {
  return cliLine(
    CLI_COMMAND.upgrade,
    moduleId,
    flagSpelling(VALUE_FLAG.answer),
    answerValue<A>(moduleId, key, value),
    flagSpelling(BOOLEAN_FLAG.apply),
  );
}

/** `anbase upgrade <module> --apply`. */
export function upgradeApplyLine(moduleId: BuiltInModuleId): string {
  return cliLine(
    CLI_COMMAND.upgrade,
    moduleId,
    flagSpelling(BOOLEAN_FLAG.apply),
  );
}
