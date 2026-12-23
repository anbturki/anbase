import type { AdditionalField } from "./schema-additional-fields";
import {
  AUTH_MODELS,
  type AuthField,
  type AuthModel,
  isExtendableModel,
  UNPREFIXED_MODELS,
} from "./schema-models";
import type { SchemaNames } from "./schema-names";

/** The extra columns the answers add to `model`. */
export function additionalOf(
  names: SchemaNames,
  model: AuthModel,
): readonly AdditionalField[] {
  if (!isExtendableModel(model)) return [];
  return names.additional[model] ?? [];
}

/** better-auth's toSnakeCase for the names the answers accept. */
export function snakeCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

export function modelNameOf(names: SchemaNames, model: AuthModel): string {
  const named = names.models[model];
  if (named !== undefined) return named;
  if (UNPREFIXED_MODELS.includes(model)) return model;
  return `${names.prefix}${model}`;
}

export function fieldNameOf<M extends AuthModel>(
  names: SchemaNames,
  model: M,
  field: AuthField<M>,
): string {
  const renamed = names.fields[model];
  return renamed?.[field] ?? field;
}

export function tableNameOf(names: SchemaNames, model: AuthModel): string {
  return snakeCase(modelNameOf(names, model));
}

export function columnNameOf<M extends AuthModel>(
  names: SchemaNames,
  model: M,
  field: AuthField<M>,
): string {
  return snakeCase(fieldNameOf(names, model, field));
}

/** Whether the generated schema differs from better-auth's own names. */
export function hasRenames(names: SchemaNames): boolean {
  const renamed = AUTH_MODELS.some(
    (model) => modelNameOf(names, model) !== model,
  );
  const changed = Object.keys(names.fields).length > 0;
  const extended = Object.keys(names.additional).length > 0;
  return renamed || changed || extended;
}
