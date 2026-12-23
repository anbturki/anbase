import type { OrganizationPlan } from "./answers";
import { personalOwnerFieldEntry } from "./personal-organization";
import type { AdditionalField } from "./schema-additional-fields";
import { additionalOf, fieldNameOf, modelNameOf } from "./schema-lookup";
import {
  AUTH_MODEL,
  AUTH_MODEL_FIELDS,
  type AuthField,
  type AuthModel,
  OWNED_FIELD,
  PLUGIN_OWNED_FIELDS,
} from "./schema-models";
import type { SchemaNames } from "./schema-names";

/** A TypeScript expression, or an object written one key per line. */
export type SourceNode = string | readonly SourceEntry[];
export type SourceEntry = readonly [key: string, value: SourceNode];

const INDENT = "  ";

function renderNode(node: SourceNode, depth: number): string {
  if (typeof node === "string") return node;
  const pad = INDENT.repeat(depth);
  return `{\n${renderEntries(node, depth + 1)}${pad}}`;
}

/** Entries at `depth` levels of indentation, each on its own line. */
export function renderEntries(
  entries: readonly SourceEntry[],
  depth: number,
): string {
  const pad = INDENT.repeat(depth);
  return entries
    .map(([key, value]) => `${pad}${key}: ${renderNode(value, depth)},\n`)
    .join("");
}

/** A field's better-auth DBFieldAttribute, as the options take it. */
export interface AdditionalFieldConfig {
  readonly type: AdditionalField["type"];
  readonly required: boolean;
  readonly input: boolean;
  readonly defaultValue?: AdditionalField["defaultValue"];
}

/** A model's name options: what betterAuth() and the plugins take. */
export interface ModelOptions {
  modelName?: string;
  fields?: Record<string, string>;
  additionalFields?: Record<string, AdditionalFieldConfig>;
}

export function additionalFieldConfig(
  field: AdditionalField,
): AdditionalFieldConfig {
  const { name: _name, ...config } = field;
  return config;
}

/** modelName, the renamed fields (leaving out `except`) and the extra columns of `model`. */
export function modelOptions<M extends AuthModel>(
  names: SchemaNames,
  model: M,
  except: readonly AuthField<M>[] = [],
): ModelOptions {
  const options: ModelOptions = {};
  const modelName = modelNameOf(names, model);
  if (modelName !== model) options.modelName = modelName;
  const all: readonly AuthField<M>[] = AUTH_MODEL_FIELDS[model];
  const renamed = all
    .filter((field) => !except.includes(field))
    .filter((field) => fieldNameOf(names, model, field) !== field);
  if (renamed.length) {
    options.fields = Object.fromEntries(
      renamed.map((field) => [field, fieldNameOf(names, model, field)]),
    );
  }
  const extra = additionalOf(names, model);
  if (extra.length) {
    options.additionalFields = Object.fromEntries(
      extra.map((field) => [field.name, additionalFieldConfig(field)]),
    );
  }
  return options;
}

function valueEntries(value: object): SourceEntry[] {
  return Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .map(([key, item]): SourceEntry => {
      if (typeof item === "object" && item !== null) {
        return [key, valueEntries(item)];
      }
      return [key, JSON.stringify(item)];
    });
}

function withEntries(
  key: string,
  entries: readonly SourceEntry[],
): SourceEntry[] {
  return entries.length ? [[key, entries]] : [];
}

export const CORE_MODELS = [
  AUTH_MODEL.user,
  AUTH_MODEL.session,
  AUTH_MODEL.account,
  AUTH_MODEL.verification,
] as const;
export type CoreModel = (typeof CORE_MODELS)[number];

/**
 * betterAuth()'s user, session, account and verification options. The
 * session column the organization plugin names itself is left to it
 * (organization.mjs schema.session): betterAuth's session.fields only maps
 * the core ones (@better-auth/core db/get-tables.mjs).
 */
export function coreModelConfig(
  names: SchemaNames,
): Partial<Record<CoreModel, ModelOptions>> {
  const config: Partial<Record<CoreModel, ModelOptions>> = {};
  for (const model of CORE_MODELS) {
    const except =
      model === AUTH_MODEL.session ? PLUGIN_OWNED_FIELDS.session : [];
    const options = modelOptions(names, model, except);
    if (Object.keys(options).length) config[model] = options;
  }
  return config;
}

/** The core options in auth.ts. */
export function coreModelOptions(names: SchemaNames): string {
  return renderEntries(valueEntries(coreModelConfig(names)), 1);
}

/** Any model's name options as source, for plugin options. */
export function modelOptionEntries<M extends AuthModel>(
  names: SchemaNames,
  model: M,
  except: readonly AuthField<M>[] = [],
): SourceEntry[] {
  return valueEntries(modelOptions(names, model, except));
}

function organizationEntries(
  plan: OrganizationPlan,
  names: SchemaNames,
): SourceEntry[] {
  const options = modelOptions(
    names,
    AUTH_MODEL.organization,
    PLUGIN_OWNED_FIELDS.organization,
  );
  const { additionalFields = {}, ...naming } = options;
  const extra = valueEntries(additionalFields);
  if (plan.personalOrgOnSignUp) {
    const owner = OWNED_FIELD.personalOwner;
    const renamed = fieldNameOf(names, AUTH_MODEL.organization, owner);
    extra.push(personalOwnerFieldEntry(renamed === owner ? null : renamed));
  }
  return [...valueEntries(naming), ...withEntries("additionalFields", extra)];
}

function sessionEntries(names: SchemaNames): SourceEntry[] {
  const owned = OWNED_FIELD.activeOrganization;
  const name = fieldNameOf(names, AUTH_MODEL.session, owned);
  if (name === owned) return [];
  return [["fields", [[owned, JSON.stringify(name)]]]];
}

/** The organization plugin's `schema` option: names, extra columns and the personal marker. */
export function organizationSchemaOption(
  plan: OrganizationPlan,
  names: SchemaNames,
): string {
  const schema: SourceEntry[] = [
    ...withEntries(AUTH_MODEL.organization, organizationEntries(plan, names)),
    ...withEntries(
      AUTH_MODEL.member,
      modelOptionEntries(names, AUTH_MODEL.member),
    ),
    ...withEntries(
      AUTH_MODEL.invitation,
      modelOptionEntries(names, AUTH_MODEL.invitation),
    ),
    ...withEntries(AUTH_MODEL.session, sessionEntries(names)),
  ];
  return renderEntries(withEntries("schema", schema), 1);
}

/** A plugin's `schema` option naming `models`, at `depth`; empty while every one keeps better-auth's names. */
export function pluginSchemaOption(
  names: SchemaNames,
  models: readonly AuthModel[],
  depth: number,
): string {
  const schema = models.flatMap((model) =>
    withEntries(model, modelOptionEntries(names, model)),
  );
  return renderEntries(withEntries("schema", schema), depth);
}
