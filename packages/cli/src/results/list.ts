import type { ModuleCategory } from "@anbase/scaffold";
import type { AnswerableModule, AnswerKind, AnswerSpec } from "../answers";
import { cursorScope } from "../contract/select";
import type { ModuleCandidate } from "../discovery";
import type { Preset } from "../presets";

/** The module fields `list --fields` can keep; `id` is always kept. */
export const LIST_MODULE_FIELDS = [
  "id",
  "name",
  "version",
  "category",
  "description",
  "requires",
  "conflicts",
  "observes",
  "answers",
] as const;
export type ListModuleField = (typeof LIST_MODULE_FIELDS)[number];
export const LIST_ALWAYS_FIELDS: readonly ListModuleField[] = ["id"];

/** Names the module list a `--cursor` belongs to. */
export const LIST_CURSOR_SCOPE = "list.modules";

/**
 * The cursor scope of one filtered list: a cursor from `list a b c` pages
 * those modules only, so `list` without the filter refuses it. `--fields`
 * only projects each entry and leaves the paging alone, so it is not part of it.
 */
export function listCursorScope(ids: readonly string[]): string {
  return cursorScope(LIST_CURSOR_SCOPE, [...new Set(ids)].sort());
}

/** `ANSWER_KINDS` keyed by kind, so a switch names each one without typing its string. */
const ANSWER_KIND = {
  boolean: "boolean",
  choice: "choice",
  choices: "choices",
  integer: "integer",
  text: "text",
} as const satisfies { readonly [K in AnswerKind]: K };

interface AnswerBase<K extends AnswerKind, T> {
  kind: K;
  description: string;
  default?: T;
}

/** An answer as `--answer <module>.<key>=<value>` takes it. */
export type ListAnswer =
  | AnswerBase<typeof ANSWER_KIND.boolean, boolean>
  | (AnswerBase<typeof ANSWER_KIND.choice, string> & {
      values: readonly string[];
    })
  | (AnswerBase<typeof ANSWER_KIND.choices, readonly string[]> & {
      values: readonly string[];
    })
  | (AnswerBase<typeof ANSWER_KIND.integer, number> & {
      min: number;
      max: number;
    })
  | (AnswerBase<typeof ANSWER_KIND.text, string> & {
      /** A regular expression source the whole value must match. */
      pattern: string;
      format: string;
    });

export type ListModule = {
  id: string;
  name: string;
  version: string;
  category: ModuleCategory;
  description: string;
  requires?: readonly string[];
  conflicts?: readonly string[];
  observes?: readonly string[];
  answers?: Readonly<Record<string, ListAnswer>>;
};

export type ListPreset = {
  id: string;
  name: string;
  description: string;
  available: boolean;
  modules: readonly string[];
};

/** An installed module package the project has not registered, so not loaded. */
export type ListCandidate = { name: string; version: string };

/** A generator `anbase generate` runs, with the answers it takes. */
export type ListGenerator = {
  id: string;
  version: string;
  command: string;
  requires: readonly string[];
  answers: Record<string, ListAnswer>;
};

export type ListData = {
  presets: readonly ListPreset[];
  /** With the presets: what `anbase generate` writes into a project. */
  generators?: readonly ListGenerator[];
  modules: readonly Partial<ListModule>[];
  /** Modules matching the filter, before paging. */
  total: number;
  truncated: boolean;
  nextCursor?: string;
  candidates?: readonly ListCandidate[];
};

export function listAnswer(spec: AnswerSpec): ListAnswer {
  const base = { description: spec.description };
  switch (spec.kind) {
    case ANSWER_KIND.boolean:
      return { ...base, kind: spec.kind, default: spec.default };
    case ANSWER_KIND.choice:
      return {
        ...base,
        kind: spec.kind,
        default: spec.default,
        values: spec.values,
      };
    case ANSWER_KIND.choices:
      return {
        ...base,
        kind: spec.kind,
        default: spec.default,
        values: spec.values,
      };
    case ANSWER_KIND.integer:
      return {
        ...base,
        kind: spec.kind,
        default: spec.default,
        min: spec.min,
        max: spec.max,
      };
    case ANSWER_KIND.text:
      return {
        ...base,
        kind: spec.kind,
        default: spec.default,
        pattern: spec.pattern.source,
        format: spec.format,
      };
  }
}

export function listAnswersOf(
  specs: Readonly<Record<string, AnswerSpec>>,
): Record<string, ListAnswer> {
  return Object.fromEntries(
    Object.entries(specs).map(([key, spec]) => [key, listAnswer(spec)]),
  );
}

function listAnswers(
  mod: AnswerableModule,
): Record<string, ListAnswer> | undefined {
  const specs = mod.answerSpecs;
  if (specs === undefined) return undefined;
  return Object.fromEntries(
    Object.entries(specs).map(([key, spec]) => [key, listAnswer(spec)]),
  );
}

export function listModule(mod: AnswerableModule): ListModule {
  return {
    id: mod.id,
    name: mod.name,
    version: mod.version,
    category: mod.category,
    description: mod.description,
    requires: mod.requires,
    conflicts: mod.conflicts,
    observes: mod.observes,
    answers: listAnswers(mod),
  };
}

export function listPreset(preset: Preset): ListPreset {
  return {
    id: preset.id,
    name: preset.name,
    description: preset.description,
    available: preset.available,
    modules: preset.modules,
  };
}

export function listCandidate(candidate: ModuleCandidate): ListCandidate {
  return { name: candidate.name, version: candidate.version };
}
