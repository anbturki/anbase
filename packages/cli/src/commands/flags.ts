import { RESOLUTION, RESOLUTIONS } from "@anbase/scaffold";
import { PIN_FLAGS } from "../bumps";
import { flagSpelling } from "../contract/spelling";
import { EJECT_VALUE_FLAGS } from "../eject/flags";

/** Value flags named in messages, checks and the command flag table, beyond the pins and eject's. */
export const VALUE_FLAG = {
  preset: "preset",
  adopt: "adopt",
  answer: "answer",
  scope: "scope",
  cwd: "cwd",
  keep: RESOLUTION.keep,
  take: RESOLUTION.take,
  targetDir: "target-dir",
  dependency: "dependency",
  description: "description",
  fields: "fields",
  limit: "limit",
  cursor: "cursor",
  detail: "detail",
  seeded: "seeded",
  namespace: "namespace",
  name: "name",
  homepage: "homepage",
  url: "url",
  out: "out",
  set: "set",
} as const;

/** Flags that take a value on any command; given bare or empty they are a usage error. */
export const VALUE_FLAGS = [
  VALUE_FLAG.preset,
  VALUE_FLAG.scope,
  VALUE_FLAG.answer,
  VALUE_FLAG.cwd,
  VALUE_FLAG.adopt,
  ...RESOLUTIONS,
  PIN_FLAGS.pin,
  PIN_FLAGS.unpin,
  VALUE_FLAG.targetDir,
  VALUE_FLAG.dependency,
  VALUE_FLAG.description,
  VALUE_FLAG.fields,
  VALUE_FLAG.limit,
  VALUE_FLAG.cursor,
  VALUE_FLAG.detail,
  VALUE_FLAG.seeded,
  VALUE_FLAG.namespace,
  VALUE_FLAG.name,
  VALUE_FLAG.homepage,
  VALUE_FLAG.url,
  VALUE_FLAG.out,
  VALUE_FLAG.set,
  ...EJECT_VALUE_FLAGS,
] as const;
export type ValueFlag = (typeof VALUE_FLAGS)[number];

export function missingValueMessage(flags: readonly string[]): string {
  const named = flags.map(flagSpelling).join(", ");
  const first = flagSpelling(flags[0] ?? "");
  return `${named} needs a value (e.g. ${first} <value> or ${first}=<value>).`;
}

/** `--detail`: `summary` returns changed entries and counts; `full` adds what stayed the same and file bodies. */
export const DETAIL_LEVELS = ["summary", "full"] as const;
export type DetailLevel = (typeof DETAIL_LEVELS)[number];
export const DETAIL_LEVEL = {
  summary: "summary",
  full: "full",
} as const satisfies Record<string, DetailLevel>;
export const DEFAULT_DETAIL_LEVEL: DetailLevel = DETAIL_LEVEL.summary;
