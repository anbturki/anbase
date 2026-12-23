import type {
  Answers,
  DeepReadonly,
  Manifest,
  Module,
  ProjectView,
} from "@anbase/scaffold";

export const ANSWER_KINDS = [
  "boolean",
  "choice",
  "choices",
  "integer",
  "text",
] as const;
export type AnswerKind = (typeof ANSWER_KINDS)[number];

/**
 * The value a project got from a module older than `version`, which did not
 * record this answer yet. `anbase upgrade` and `anbase add --force` fill it
 * in for such a project, so its output does not move; everything else gets
 * `default`.
 */
export interface RecordedBefore<T> {
  readonly version: string;
  readonly value: T;
}

interface SpecValue<T> {
  readonly description: string;
  readonly default?: T;
  readonly recordedBefore?: RecordedBefore<T>;
}

/**
 * `default` is the value the module applies when the answer is not given,
 * recorded in the manifest at apply time. Leave it out for an answer
 * whose default follows from another one (a port slot from `portBlock`), so
 * its absence keeps meaning "derive it".
 */
export type AnswerSpec =
  | (SpecValue<boolean> & {
      readonly kind: Extract<AnswerKind, "boolean">;
    })
  | (SpecValue<string> & {
      readonly kind: Extract<AnswerKind, "choice">;
      readonly values: readonly string[];
    })
  | (SpecValue<readonly string[]> & {
      readonly kind: Extract<AnswerKind, "choices">;
      readonly values: readonly string[];
    })
  | (SpecValue<number> & {
      readonly kind: Extract<AnswerKind, "integer">;
      readonly min: number;
      readonly max: number;
    })
  | (SpecValue<string> & {
      readonly kind: Extract<AnswerKind, "text">;
      readonly pattern: RegExp;
      /** What a valid value looks like, for error messages and `anbase list`. */
      readonly format: string;
      /**
       * A rule a pattern cannot say, given the project's manifest when there
       * is one; returns why the value is refused.
       */
      readonly check?: (
        value: string,
        manifest?: Manifest,
      ) => string | undefined;
    });

export type AnswerSpecs = Readonly<Record<string, AnswerSpec>>;

/**
 * What a module's `checkRender` reads: the project before and after one step
 * of a command, read-only, with manifests that are copies. Only the
 * manifests differ between steps: every view reads files as they are before
 * the command runs, since no step has written yet. Decide from answers, not
 * from files an earlier step would write.
 */
export interface RenderCheck {
  readonly before: ProjectView;
  readonly after: ProjectView;
  /** The step applies the module itself; otherwise only its sibling hooks run. */
  readonly applying: boolean;
}

/** A module that can declare which answers it takes from `--answer`. */
export type AnswerableModule = Module & {
  readonly answerSpecs?: AnswerSpecs;
  /**
   * Throws (or rejects) with what the module's apply or sibling hooks would
   * throw for a step of a command, so `anbase add` and `anbase remove`
   * refuse before any module writes.
   */
  readonly checkRender?: (check: RenderCheck) => void | Promise<void>;
};

export class AnswerError extends Error {}

const BOOLEAN_VALUES: Readonly<Record<string, boolean>> = {
  true: true,
  false: false,
};

/** How an answer is named in errors: the flag, or the value a manifest records. */
const ANSWER_SOURCES = {
  flag: "--answer",
  recorded: "recorded answer",
} as const;
type AnswerSource = (typeof ANSWER_SOURCES)[keyof typeof ANSWER_SOURCES];

interface ParseContext {
  readonly source?: AnswerSource;
  readonly manifest?: Manifest;
}

type TextCheck = Extract<AnswerSpec, { kind: "text" }>["check"];

// A check that throws refuses the value with its message, as an AnswerError
// like every other refusal, never as a stack trace.
function checkedText(
  check: TextCheck,
  raw: string,
  manifest: Manifest | undefined,
): string | undefined {
  try {
    return check?.(raw, manifest);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

function parseValue(
  spec: AnswerSpec,
  raw: string,
  name: string,
  { source = ANSWER_SOURCES.flag, manifest }: ParseContext = {},
): unknown {
  const label = `${source} ${name}`;
  switch (spec.kind) {
    case "boolean": {
      const value = BOOLEAN_VALUES[raw];
      if (value === undefined) {
        throw new AnswerError(`${label} takes true or false, not "${raw}".`);
      }
      return value;
    }
    case "choice": {
      if (!spec.values.includes(raw)) {
        throw new AnswerError(
          `${label} takes one of ${spec.values.join(", ")}, not "${raw}".`,
        );
      }
      return raw;
    }
    case "choices": {
      const picked = raw.split(",").map((value) => value.trim());
      const unknown = picked.filter((value) => !spec.values.includes(value));
      if (unknown.length) {
        throw new AnswerError(
          `${label} takes a comma-separated list of ${spec.values.join(", ")}; unknown: ${unknown.join(", ")}.`,
        );
      }
      return picked;
    }
    case "integer": {
      const value = Number(raw);
      if (!/^\d+$/.test(raw) || value < spec.min || value > spec.max) {
        throw new AnswerError(
          `${label} takes an integer from ${spec.min} to ${spec.max}, not "${raw}".`,
        );
      }
      return value;
    }
    case "text": {
      if (!spec.pattern.test(raw)) {
        throw new AnswerError(`${label} takes ${spec.format}, not "${raw}".`);
      }
      const refused = checkedText(spec.check, raw, manifest);
      if (refused !== undefined) {
        throw new AnswerError(`${label}=${raw}: ${refused}.`);
      }
      return raw;
    }
  }
}

function splitAnswer(raw: string): {
  moduleId: string;
  key: string;
  value: string;
} {
  const eq = raw.indexOf("=");
  const dot = raw.indexOf(".");
  if (dot <= 0 || eq <= dot + 1) {
    throw new AnswerError(
      `--answer takes <module>.<key>=<value> (e.g. auth.methods=emailCode,emailLink), not "${raw}".`,
    );
  }
  return {
    moduleId: raw.slice(0, dot),
    key: raw.slice(dot + 1, eq),
    value: raw.slice(eq + 1),
  };
}

/**
 * Turns `--answer <module>.<key>=<value>` flags into per-module answers,
 * checked against each module's declared `answerSpecs`. Only modules this
 * command is about to apply can be answered, so nothing is written on a typo.
 */
export function parseAnswers(
  raws: readonly string[],
  modules: readonly AnswerableModule[],
  manifest?: Manifest,
): Record<string, Answers> {
  const answers: Record<string, Answers> = {};
  for (const raw of raws) {
    const { moduleId, key, value } = splitAnswer(raw);
    const module = modules.find((m) => m.id === moduleId);
    if (!module) {
      throw new AnswerError(
        `--answer ${moduleId}.${key}: "${moduleId}" is not a module this command applies.`,
      );
    }
    const spec = module.answerSpecs?.[key];
    if (!spec) {
      const known = Object.keys(module.answerSpecs ?? {});
      const hint = known.length
        ? `it takes ${known.join(", ")}`
        : "it takes no answers";
      throw new AnswerError(
        `--answer ${moduleId}.${key}: unknown key; ${hint}.`,
      );
    }
    answers[moduleId] = {
      ...answers[moduleId],
      [key]: parseValue(spec, value, `${moduleId}.${key}`, { manifest }),
    };
  }
  return answers;
}

/** The answers a module declares a static default for. */
export function defaultAnswers(module: AnswerableModule): Answers {
  const defaults: Answers = {};
  for (const [key, spec] of Object.entries(module.answerSpecs ?? {})) {
    if (spec.default !== undefined) defaults[key] = spec.default;
  }
  return defaults;
}

/**
 * Every module about to be applied gets an answers entry with its declared
 * defaults under the passed answers, so the manifest records what it
 * rendered with rather than an empty entry.
 */
export function withDefaultAnswers(
  modules: readonly AnswerableModule[],
  passed: Readonly<Record<string, Answers>>,
): Record<string, Answers> {
  const answers: Record<string, Answers> = { ...passed };
  for (const module of modules) {
    answers[module.id] = { ...defaultAnswers(module), ...passed[module.id] };
  }
  return answers;
}

/**
 * Throws naming the first recorded answer of `ids` its module's spec refuses,
 * so a hand-edited manifest fails before any module hook runs.
 */
export function checkRecordedAnswers(
  modules: readonly AnswerableModule[],
  manifest: Manifest,
  ids: readonly string[],
): void {
  for (const module of modules) {
    if (!ids.includes(module.id)) continue;
    const recorded = manifest.modules[module.id]?.answers ?? {};
    checkAnswerValues(module, recorded, manifest);
  }
}

/** Throws an AnswerError for the first of `answers` the module's spec refuses. */
export function checkAnswerValues(
  module: Pick<AnswerableModule, "id" | "answerSpecs">,
  answers: Readonly<Answers>,
  manifest?: Manifest,
): void {
  for (const [key, spec] of Object.entries(module.answerSpecs ?? {})) {
    const value = answers[key];
    if (isUnset(value)) continue;
    parseRecordedAnswer(spec, value, `${module.id}.${key}`, manifest);
  }
}

/** A recorded `null` means the same as a missing answer: the default applies. */
export function isUnset(value: unknown): value is null | undefined {
  return value === undefined || value === null;
}

/** One `--answer` value, checked against its spec; for a command whose answers belong to no module. */
export function parseFlagAnswer(
  spec: AnswerSpec,
  raw: string,
  name: string,
  manifest?: Manifest,
): unknown {
  return parseValue(spec, raw, name, { manifest });
}

/** A value read back from a manifest, checked by the rules `--answer` uses. */
export function parseRecordedAnswer(
  spec: AnswerSpec,
  value: unknown,
  name: string,
  manifest?: Manifest,
): unknown {
  return parseValue(spec, answerText(value), name, {
    source: ANSWER_SOURCES.recorded,
    manifest,
  });
}

/** An answer `anbase upgrade` or `add --force` fills in from `RecordedBefore`. */
export interface RecordedBeforeFill {
  readonly moduleId: string;
  readonly key: string;
  readonly value: unknown;
  /** The module version that started recording the answer. */
  readonly since: string;
}

const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

/** A manifest version that is not a version (hand-edited) is never treated as older. */
export function predates(recorded: string, since: string): boolean {
  const comparable = VERSION.test(recorded) && VERSION.test(since);
  return comparable && Bun.semver.order(recorded, since) < 0;
}

/** The value as `--answer` would spell it, so it is checked by the same rules. */
export function answerText(value: unknown): string {
  return Array.isArray(value) ? value.join(",") : String(value);
}

/** Throws when a module's `recordedBefore.value` is not a value its own spec accepts. */
function checkRecordedBefore(
  moduleId: string,
  key: string,
  spec: AnswerSpec,
  value: unknown,
): void {
  try {
    parseValue(spec, answerText(value), `${moduleId}.${key}`);
  } catch (error) {
    if (!(error instanceof AnswerError)) throw error;
    throw new Error(
      `${moduleId}: answerSpecs.${key}.recordedBefore.value is not a value the answer takes. ${error.message}`,
    );
  }
}

/**
 * The answers each module the manifest records at a version below a spec's
 * `recordedBefore.version` lacks, with the value it rendered with then.
 * Answers passed on the command line win, so they are left out.
 */
export function recordedBeforeFills(
  modules: readonly Pick<AnswerableModule, "id" | "answerSpecs">[],
  manifest: DeepReadonly<Manifest>,
  passed: Readonly<Record<string, Answers>> = {},
): RecordedBeforeFill[] {
  const fills: RecordedBeforeFill[] = [];
  for (const module of modules) {
    const entry = manifest.modules[module.id];
    if (!entry) continue;
    for (const [key, spec] of Object.entries(module.answerSpecs ?? {})) {
      const before = spec.recordedBefore;
      if (!before || !predates(entry.version, before.version)) continue;
      const known =
        entry.answers?.[key] !== undefined ||
        passed[module.id]?.[key] !== undefined;
      if (known) continue;
      checkRecordedBefore(module.id, key, spec, before.value);
      fills.push({
        moduleId: module.id,
        key,
        value: before.value,
        since: before.version,
      });
    }
  }
  return fills;
}

/** `passed` with each fill added to its module's answers. */
export function withFills(
  passed: Readonly<Record<string, Answers>>,
  fills: readonly RecordedBeforeFill[],
): Record<string, Answers> {
  const answers: Record<string, Answers> = { ...passed };
  for (const fill of fills) {
    answers[fill.moduleId] = {
      ...answers[fill.moduleId],
      [fill.key]: fill.value,
    };
  }
  return answers;
}
