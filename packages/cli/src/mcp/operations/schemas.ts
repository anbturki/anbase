import { z } from "zod";
import { DETAIL_LEVELS } from "../../commands/flags";
import { PROJECT_DIR_CHAIN } from "../config";

const MAX_PATH_CHARS = 4096;
const MAX_NAME_CHARS = 214;
const MAX_TEXT_CHARS = 4096;
const MAX_LIST_ITEMS = 64;

/** An npm package name or a module id. Neither part starts with a dash, so no name can pass for a flag. */
export const NAME_PATTERN =
  /^(@[a-z0-9~][a-z0-9-._~]*\/)?[a-z0-9~][a-z0-9-._~]*$/;
/** An npm scope, as `init --scope` and `upgrade --scope` check it, never starting with a dash after the @. */
const SCOPE_PATTERN = /^@[a-z0-9~][a-z0-9-._~]*$/;
const ANSWER_KEY_PATTERN = /^[a-z0-9][a-z0-9-]*\.[A-Za-z][A-Za-z0-9]*$/;

export const projectDir = z
  .string()
  .min(1)
  .max(MAX_PATH_CHARS)
  .optional()
  .describe(
    `The project's directory (absolute, or relative to the default project). Default: ${PROJECT_DIR_CHAIN}. Must lie inside the server's roots.`,
  );

export const name = z.string().max(MAX_NAME_CHARS).regex(NAME_PATTERN);

export const scope = z.string().max(MAX_NAME_CHARS).regex(SCOPE_PATTERN);

export const names = z.array(name).max(MAX_LIST_ITEMS);

export const text = z.string().min(1).max(MAX_TEXT_CHARS);

export const texts = z.array(text).max(MAX_LIST_ITEMS);

export const relativePath = z
  .string()
  .min(1)
  .max(MAX_PATH_CHARS)
  .describe("A path inside the project, relative to its root.");

export const paths = z.array(relativePath).max(MAX_LIST_ITEMS);

export const answers = z
  .record(
    z.string().max(MAX_NAME_CHARS).regex(ANSWER_KEY_PATTERN),
    z.union([z.string().max(MAX_TEXT_CHARS), z.number(), z.boolean()]),
  )
  .optional()
  .describe(
    'Module options, keyed "<module>.<key>" (list_modules returns each module\'s answers with kind, default and allowed values), e.g. {"auth.methods": "password,emailCode"}.',
  );

export const detail = z
  .enum(DETAIL_LEVELS)
  .optional()
  .describe(
    "summary (default): changed entries and counts. full: also unchanged entries, diffs and file bodies; costs far more.",
  );
