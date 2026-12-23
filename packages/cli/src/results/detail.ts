import {
  DEFAULT_DETAIL_LEVEL,
  DETAIL_LEVELS,
  type DetailLevel,
  VALUE_FLAG,
} from "../commands/flags";
import { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import { flagSpelling } from "../contract/spelling";
import { printable } from "../printable";

function isDetailLevel(value: string): value is DetailLevel {
  return DETAIL_LEVELS.some((level) => level === value);
}

/** `--detail` shapes the --json result only; human output is the same at either level. */
export function detailLevelOf(value: string | undefined): DetailLevel {
  if (value === undefined) return DEFAULT_DETAIL_LEVEL;
  if (isDetailLevel(value)) return value;
  const flag = flagSpelling(VALUE_FLAG.detail);
  throw new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `${flag} takes ${DETAIL_LEVELS.join(" or ")}, not "${printable(value)}".`,
    param: flag,
    missing: [{ flag, choices: DETAIL_LEVELS }],
  });
}
