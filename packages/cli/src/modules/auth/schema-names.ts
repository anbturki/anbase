import type { AnswerSpecs } from "../../answers";
import { AUTH_DEFAULTS } from "./defaults";
import {
  ADDITIONAL_FIELDS_SPEC,
  type AdditionalFields,
  resolveAdditionalFields,
} from "./schema-additional-fields";
import {
  answerEntries,
  answerList,
  failAnswer,
  IDENTIFIER,
  NAME_FORMAT,
  oneOf,
} from "./schema-answer-parsing";
import {
  AUTH_MODEL_FIELDS,
  AUTH_MODELS,
  type AuthField,
  type AuthModel,
  isAuthModel,
  isFieldOf,
  type ModelFieldMap,
} from "./schema-models";

const MODEL = oneOf(AUTH_MODELS);
const MODEL_NAMES = answerList(`${MODEL}=${IDENTIFIER}`);
const FIELD_NAMES = answerList(`${MODEL}\\.[a-zA-Z]+=${IDENTIFIER}`);
const TABLE_NAME_PREFIX = /^(?:[a-z][a-z0-9]*_)?$/;
const MODEL_NAMES_FORMAT = `empty, or comma-separated <model>=<name> over ${AUTH_MODELS.join(", ")}; ${NAME_FORMAT}`;
const FIELD_NAMES_FORMAT = `empty, or comma-separated <model>.<field>=<name> such as member.organizationId=workspaceId (each model's fields are listed in the anbase-auth skill's "Naming the auth tables and columns"); ${NAME_FORMAT}`;
const PREFIX_FORMAT =
  'empty, or lowercase letters and digits ending in "_", such as auth_';

export interface SchemaNameAnswers {
  modelNames?: string;
  fieldNames?: string;
  tableNamePrefix?: string;
  additionalFields?: string;
}

export const SCHEMA_NAME_ANSWER_SPECS: AnswerSpecs = {
  modelNames: {
    kind: "text",
    pattern: MODEL_NAMES,
    format: MODEL_NAMES_FORMAT,
    description:
      "better-auth model names, as <model>=<name> (organization=workspace,member=workspaceMember,oauthClient=mcpClient): the table is the name in snake_case. A model left out keeps better-auth's own name, after tableNamePrefix (default: empty).",
    default: AUTH_DEFAULTS.modelNames,
  },
  fieldNames: {
    kind: "text",
    pattern: FIELD_NAMES,
    format: FIELD_NAMES_FORMAT,
    description:
      "better-auth field names, as <model>.<field>=<name> (member.organizationId=workspaceId): the column is the name in snake_case. A field left out keeps its own name (default: empty).",
    default: AUTH_DEFAULTS.fieldNames,
  },
  tableNamePrefix: {
    kind: "text",
    pattern: TABLE_NAME_PREFIX,
    format: PREFIX_FORMAT,
    description:
      "Put before the name of every auth model modelNames does not name, so auth_ gives auth_user, auth_session and auth_rate_limit; the MCP OAuth models (oauth*, jwks) keep their own names unless modelNames names them (default: empty).",
    default: AUTH_DEFAULTS.tableNamePrefix,
  },
  additionalFields: ADDITIONAL_FIELDS_SPEC,
};

/** The names the generated schema uses; anything absent keeps better-auth's own. */
export interface SchemaNames {
  readonly prefix: string;
  readonly models: Readonly<Partial<Record<AuthModel, string>>>;
  readonly fields: ModelFieldMap<string>;
  readonly additional: AdditionalFields;
}

type MutableFieldMap = {
  [M in AuthModel]?: Partial<Record<AuthField<M>, string>>;
};

function modelOf(key: string, value: string): AuthModel {
  if (!isAuthModel(value)) {
    failAnswer(key, `one of ${AUTH_MODELS.join(", ")}`, value);
  }
  return value;
}

function rename<M extends AuthModel>(
  fields: MutableFieldMap,
  model: M,
  field: string,
  name: string,
): void {
  if (!isFieldOf(model, field)) {
    failAnswer(
      `fieldNames ${model}.${field}`,
      `one of ${model}'s fields (${AUTH_MODEL_FIELDS[model].join(", ")})`,
      field,
    );
  }
  if (name === field) return;
  const current: Partial<Record<AuthField<M>, string>> = fields[model] ?? {};
  fields[model] = { ...current, [field]: name };
}

function renamedFields(value: unknown): ModelFieldMap<string> {
  const fields: MutableFieldMap = {};
  const pairs = answerEntries(
    "fieldNames",
    value,
    FIELD_NAMES,
    FIELD_NAMES_FORMAT,
  );
  for (const [target, name] of pairs) {
    const [modelKey = "", field = ""] = target.split(".");
    rename(fields, modelOf("fieldNames", modelKey), field, name);
  }
  return fields;
}

function tableNamePrefix(value: unknown): string {
  if (value === undefined || value === null) {
    return AUTH_DEFAULTS.tableNamePrefix;
  }
  if (typeof value !== "string" || !TABLE_NAME_PREFIX.test(value)) {
    failAnswer("tableNamePrefix", PREFIX_FORMAT, value);
  }
  return value;
}

/** The naming answers, each checked; a field renamed to its own name is dropped. */
export function resolveSchemaNames(answers: SchemaNameAnswers): SchemaNames {
  const models: Partial<Record<AuthModel, string>> = {};
  const pairs = answerEntries(
    "modelNames",
    answers.modelNames,
    MODEL_NAMES,
    MODEL_NAMES_FORMAT,
  );
  for (const [key, name] of pairs) {
    models[modelOf("modelNames", key)] = name;
  }
  return {
    prefix: tableNamePrefix(answers.tableNamePrefix),
    models,
    fields: renamedFields(answers.fieldNames),
    additional: resolveAdditionalFields(answers.additionalFields),
  };
}

export const DEFAULT_SCHEMA_NAMES: SchemaNames = {
  prefix: "",
  models: {},
  fields: {},
  additional: {},
};
