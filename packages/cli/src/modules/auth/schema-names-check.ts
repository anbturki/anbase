import { AnswerError } from "../../answers";
import {
  AUTH_REFERENCES,
  AUTH_UNIQUE_FIELDS,
  type AuthColumn,
  GENERATED_SCHEMA_IMPORTS,
  ID_FIELD,
  JS_RESERVED_WORDS,
  MAX_IDENTIFIER,
} from "./schema-constraints";
import {
  FEATURE_ANSWER,
  fieldFeature,
  MODEL_FEATURE,
  type SchemaFeatures,
} from "./schema-features";
import {
  additionalOf,
  columnNameOf,
  fieldNameOf,
  modelNameOf,
  snakeCase,
  tableNameOf,
} from "./schema-lookup";
import {
  AUTH_MODEL_FIELDS,
  AUTH_MODELS,
  type AuthField,
  type AuthModel,
  isFieldOf,
} from "./schema-models";
import type { SchemaNames } from "./schema-names";
import { memberUniqueIndexName } from "./schema-sql-names";

const TAKEN_EXPORTS: ReadonlySet<string> = new Set([
  ...GENERATED_SCHEMA_IMPORTS,
  ...JS_RESERVED_WORDS,
]);

function refuse(message: string): never {
  throw new AnswerError(`auth: ${message}`);
}

export function generatedModels(features: SchemaFeatures): AuthModel[] {
  return AUTH_MODELS.filter((model) => {
    const feature = MODEL_FEATURE[model];
    return feature === undefined || features[feature];
  });
}

export function generatedFields<M extends AuthModel>(
  model: M,
  features: SchemaFeatures,
): AuthField<M>[] {
  const fields: readonly AuthField<M>[] = AUTH_MODEL_FIELDS[model];
  return fields.filter((field) => {
    const feature = fieldFeature(model, field);
    return feature === undefined || features[feature];
  });
}

function checkGenerated(names: SchemaNames, features: SchemaFeatures): void {
  const models = generatedModels(features);
  for (const model of AUTH_MODELS) {
    const feature = MODEL_FEATURE[model];
    const renamed = Object.keys(names.fields[model] ?? {});
    const extended = additionalOf(names, model);
    const named = names.models[model] !== undefined;
    if (!named && !renamed.length && !extended.length) continue;
    if (!models.includes(model) && feature !== undefined) {
      refuse(
        `modelNames, fieldNames or additionalFields name ${model}, which is only generated with ${FEATURE_ANSWER[feature]}.`,
      );
    }
    for (const field of renamed) {
      if (!isFieldOf(model, field)) continue;
      const gate = fieldFeature(model, field);
      if (gate !== undefined && !features[gate]) {
        refuse(
          `fieldNames names ${model}.${field}, which is only generated with ${FEATURE_ANSWER[gate]}.`,
        );
      }
    }
  }
}

function assertDistinct(values: readonly string[], what: string): void {
  const twice = values.filter((value, i) => values.indexOf(value) !== i);
  if (twice.length) refuse(`${what} ${twice[0]} is used twice.`);
}

function assertLength(identifier: string, what: string): void {
  if (identifier.length <= MAX_IDENTIFIER) return;
  refuse(
    `${what} ${identifier} is ${identifier.length} characters; Postgres keeps ${MAX_IDENTIFIER}, so pick a shorter name.`,
  );
}

function checkModels(names: SchemaNames, models: readonly AuthModel[]): void {
  const exported = models.map((model) => modelNameOf(names, model));
  for (const name of exported) {
    if (TAKEN_EXPORTS.has(name)) {
      refuse(`model name ${name} is taken in the generated schema file.`);
    }
  }
  assertDistinct(
    [...exported, ...exported.map((name) => `${name}Relations`)],
    "model name",
  );
  const tables = models.map((model) => tableNameOf(names, model));
  assertDistinct(tables, "table");
  for (const table of tables) assertLength(table, "table");
}

function extraNames(names: SchemaNames, model: AuthModel): string[] {
  const extra = additionalOf(names, model);
  return extra.map((field) => field.name);
}

function checkFields<M extends AuthModel>(
  names: SchemaNames,
  model: M,
  features: SchemaFeatures,
): void {
  const fields = generatedFields(model, features);
  const table = tableNameOf(names, model);
  const extra = extraNames(names, model);
  const keys = [
    ...fields.map((field) => fieldNameOf(names, model, field)),
    ...extra,
  ];
  const columns = [
    ...fields.map((field) => columnNameOf(names, model, field)),
    ...extra.map(snakeCase),
  ];
  const logical: readonly string[] = AUTH_MODEL_FIELDS[model];
  const clash = extra.find((name) => logical.includes(name));
  if (clash !== undefined) {
    refuse(
      `additionalFields ${model}.${clash} is one of better-auth's own fields.`,
    );
  }
  assertDistinct([ID_FIELD, ...keys], `${model} field name`);
  assertDistinct([ID_FIELD, ...columns], `${table} column`);
  for (const column of columns) assertLength(column, `${table} column`);
}

function columnOf(names: SchemaNames, column: AuthColumn): string {
  if (!isFieldOf(column.model, column.field)) return column.field;
  return columnNameOf(names, column.model, column.field);
}

function checkConstraints(names: SchemaNames, features: SchemaFeatures): void {
  const models = generatedModels(features);
  const present = (column: AuthColumn) =>
    models.includes(column.model) &&
    isFieldOf(column.model, column.field) &&
    generatedFields(column.model, features).some((f) => f === column.field);
  for (const ref of AUTH_REFERENCES) {
    if (!present(ref)) continue;
    const table = tableNameOf(names, ref.model);
    const target = tableNameOf(names, ref.target);
    const targetColumn = columnOf(names, {
      model: ref.target,
      field: ref.targetField ?? ID_FIELD,
    });
    assertLength(
      `${table}_${columnOf(names, ref)}_${target}_${targetColumn}_fk`,
      "foreign key",
    );
  }
  for (const unique of AUTH_UNIQUE_FIELDS) {
    if (!present(unique)) continue;
    const table = tableNameOf(names, unique.model);
    assertLength(
      `${table}_${columnOf(names, unique)}_unique`,
      "unique constraint",
    );
  }
  if (features.organizations) {
    assertLength(memberUniqueIndexName(names), "index");
  }
}

/** Refuses names the generated schema cannot hold, before anything is written. */
export function checkSchemaNames(
  names: SchemaNames,
  features: SchemaFeatures,
): void {
  checkGenerated(names, features);
  const models = generatedModels(features);
  checkModels(names, models);
  for (const model of models) checkFields(names, model, features);
  checkConstraints(names, features);
}
