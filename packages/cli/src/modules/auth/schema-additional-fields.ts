import { AnswerError, type AnswerSpec } from "../../answers";
import { AUTH_DEFAULTS } from "./defaults";
import {
  answerEntries,
  answerList,
  IDENTIFIER,
  oneOf,
} from "./schema-answer-parsing";
import {
  ADDITIONAL_FIELD_TYPE,
  ADDITIONAL_FIELD_TYPES,
  type AdditionalFieldType,
  EXTENDABLE_MODELS,
  type ExtendableModel,
  isExtendableModel,
} from "./schema-models";

export const ADDITIONAL_FIELD_FLAG = {
  required: "required",
  input: "input",
  default: "default",
} as const;

const DEFAULT_VALUE = "[A-Za-z0-9_.-]{1,64}";
const FLAGS = `(?::${ADDITIONAL_FIELD_FLAG.required}|:${ADDITIONAL_FIELD_FLAG.input}|:${ADDITIONAL_FIELD_FLAG.default}=${DEFAULT_VALUE})*`;
const ENTRY = `${oneOf(EXTENDABLE_MODELS)}\\.${IDENTIFIER}=${oneOf(ADDITIONAL_FIELD_TYPES)}${FLAGS}`;
const ADDITIONAL_FIELDS = answerList(ENTRY);
const FORMAT = `empty, or comma-separated <model>.<field>=<type>[:required][:input][:default=<value>] over ${EXTENDABLE_MODELS.join(", ")}, <type> one of ${ADDITIONAL_FIELD_TYPES.join(", ")}`;

const NUMBER = /^-?\d+(?:\.\d+)?$/;
const BOOLEAN_TEXT = { true: true, false: false } as const;

export type AdditionalFieldDefault = string | number | boolean;

/** One extra column, rendered as a better-auth DBFieldAttribute. */
export interface AdditionalField {
  readonly name: string;
  readonly type: AdditionalFieldType;
  readonly required: boolean;
  /** Whether a request body may set it; better-auth's own default is true (db/type.d.mts). */
  readonly input: boolean;
  readonly defaultValue?: AdditionalFieldDefault;
}

export type AdditionalFields = Readonly<
  Partial<Record<ExtendableModel, readonly AdditionalField[]>>
>;

export const ADDITIONAL_FIELDS_SPEC: AnswerSpec = {
  kind: "text",
  pattern: ADDITIONAL_FIELDS,
  format: FORMAT,
  description:
    "Extra columns on better-auth's models, as <model>.<field>=<type> plus :required, :input (a request body may set it; without it only server code can) and :default=<value>, e.g. user.plan=string:default=free (default: empty).",
  default: AUTH_DEFAULTS.additionalFields,
};

function isFieldType(value: string): value is AdditionalFieldType {
  return ADDITIONAL_FIELD_TYPES.some((type) => type === value);
}

function refuse(target: string, reason: string): never {
  throw new AnswerError(`auth: additionalFields ${target} ${reason}.`);
}

function typedDefault(
  target: string,
  type: AdditionalFieldType,
  text: string,
): AdditionalFieldDefault {
  if (type === ADDITIONAL_FIELD_TYPE.string) return text;
  if (type === ADDITIONAL_FIELD_TYPE.number && NUMBER.test(text))
    return Number(text);
  if (
    type === ADDITIONAL_FIELD_TYPE.boolean &&
    Object.hasOwn(BOOLEAN_TEXT, text)
  ) {
    return text === String(true);
  }
  return refuse(target, `cannot default to ${text} as a ${type}`);
}

function parseField(target: string, spec: string): AdditionalField {
  const [type = "", ...flags] = spec.split(":");
  const name = target.slice(target.indexOf(".") + 1);
  if (!isFieldType(type)) refuse(target, `has no type ${type}`);
  const flagNames = flags.map((flag) => flag.split("=")[0]);
  const repeated = flagNames.find((flag, i) => flagNames.indexOf(flag) !== i);
  if (repeated !== undefined) refuse(target, `repeats :${repeated}`);
  const prefix = `${ADDITIONAL_FIELD_FLAG.default}=`;
  const defaultText = flags
    .find((flag) => flag.startsWith(prefix))
    ?.slice(prefix.length);
  const field: AdditionalField = {
    name,
    type,
    required: flags.includes(ADDITIONAL_FIELD_FLAG.required),
    input: flags.includes(ADDITIONAL_FIELD_FLAG.input),
    defaultValue:
      defaultText === undefined
        ? undefined
        : typedDefault(target, type, defaultText),
  };
  // better-auth writes rows no request body reaches: a session
  // (db/internal-adapter.mjs:247 createSession), a magic-link or OAuth user
  // (plugins/magic-link/index.mjs:164, oauth2/link-account.mjs:275), a member
  // (plugins/organization/adapter.mjs:286 createMember). A required column
  // without a default fails those.
  if (field.required && field.defaultValue === undefined) {
    refuse(target, "is required but has no :default");
  }
  return field;
}

/** The additionalFields answer, per model, in the order written. */
export function resolveAdditionalFields(value: unknown): AdditionalFields {
  const fields: Partial<Record<ExtendableModel, AdditionalField[]>> = {};
  for (const [target, spec] of answerEntries(
    "additionalFields",
    value,
    ADDITIONAL_FIELDS,
    FORMAT,
  )) {
    const model = target.slice(0, target.indexOf("."));
    if (!isExtendableModel(model)) refuse(target, "names no extendable model");
    fields[model] = [...(fields[model] ?? []), parseField(target, spec)];
  }
  return fields;
}
