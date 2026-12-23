import {
  CONTAINERS_FIELD,
  DURABLE_OBJECTS_FIELD,
  ENV_FIELD,
  HYPERDRIVE_FIELD,
  R2_BUCKETS_FIELD,
  SEND_EMAIL_FIELD,
  SERVICES_FIELD,
  WORKFLOWS_FIELD,
} from "./bindings";

/**
 * Binding lists whose entries anbase owns one by one, by their name field,
 * so a project's own entries in the same list survive every rewrite.
 */
const NAMED_LIST_NAME_FIELDS = [
  [HYPERDRIVE_FIELD, "binding"],
  [R2_BUCKETS_FIELD, "binding"],
  [SEND_EMAIL_FIELD, "name"],
  [SERVICES_FIELD, "binding"],
  [WORKFLOWS_FIELD, "binding"],
  [CONTAINERS_FIELD, "class_name"],
] as const;

/** A binding list anbase owns entry by entry. */
export type NamedBindingList = (typeof NAMED_LIST_NAME_FIELDS)[number][0];

export const NAMED_BINDING_LISTS: ReadonlyMap<string, string> = new Map(
  NAMED_LIST_NAME_FIELDS,
);

/**
 * Named lists whose entries anbase owns field by field: a key anbase does not
 * write in an entry (a container's image_vars or rollout settings) stays.
 */
export const FIELD_MERGED_LISTS: ReadonlySet<string> = new Set([
  CONTAINERS_FIELD,
]);

/**
 * Objects holding a named list anbase owns entry by entry: the field, its
 * list and the list's name field. Every other key of the object is kept.
 */
export const NESTED_NAMED_LISTS: ReadonlyMap<
  string,
  { readonly list: string; readonly name: string }
> = new Map([[DURABLE_OBJECTS_FIELD, { list: "bindings", name: "name" }]]);

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// An entry without a string name is left where it is, never replaced or removed.
function nameOf(entry: unknown, field: string): string | undefined {
  if (!isFields(entry)) return undefined;
  const name = entry[field];
  return typeof name === "string" ? name : undefined;
}

/**
 * The project's list with anbase's entries laid in: an entry anbase
 * generates replaces the one of the same name where it stands, a new one
 * is appended, and every other entry stays. An empty result is undefined.
 */
export function mergeNamedList(
  existing: unknown,
  generated: unknown,
  field: string,
  byField = false,
): unknown[] | undefined {
  const current: readonly unknown[] = Array.isArray(existing) ? existing : [];
  const wanted: readonly unknown[] = Array.isArray(generated) ? generated : [];
  const byName = new Map(wanted.map((entry) => [nameOf(entry, field), entry]));
  const merged = current.map((entry) => {
    const name = nameOf(entry, field);
    const replacement = byName.get(name);
    byName.delete(name);
    if (replacement === undefined) return entry;
    return byField ? mergeFields(entry, replacement) : replacement;
  });
  merged.push(...byName.values());
  return merged.length ? merged : undefined;
}

// anbase's defined fields over the project's entry; an undefined one leaves
// the project's value.
function mergeFields(entry: unknown, replacement: unknown): unknown {
  if (!isFields(entry) || !isFields(replacement)) return replacement;
  return { ...entry, ...definedEntries(replacement) };
}

function withoutName(list: unknown, field: string, name: string): unknown {
  if (!Array.isArray(list)) return list;
  const kept = list.filter((entry) => nameOf(entry, field) !== name);
  return kept.length ? kept : undefined;
}

function definedEntries(fields: Fields): Fields | undefined {
  const kept = Object.entries(fields).filter(
    ([, value]) => value !== undefined,
  );
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/**
 * The project's object with anbase's entries laid into its named list, as
 * `mergeNamedList` does for a top-level list; its other keys stay. An
 * object left empty is undefined.
 */
export function mergeNestedNamedList(
  existing: unknown,
  generated: unknown,
  field: string,
): Fields | undefined {
  const nested = NESTED_NAMED_LISTS.get(field);
  const current = isFields(existing) ? existing : {};
  if (nested === undefined) return isFields(generated) ? generated : undefined;
  const wanted = isFields(generated) ? generated[nested.list] : undefined;
  const list = mergeNamedList(current[nested.list], wanted, nested.name);
  return definedEntries({ ...current, [nested.list]: list });
}

function withoutNestedName(value: unknown, field: string, name: string) {
  const nested = NESTED_NAMED_LISTS.get(field);
  if (nested === undefined || !isFields(value)) return value;
  const list = withoutName(value[nested.list], nested.name, name);
  return definedEntries({ ...value, [nested.list]: list });
}

function strippedValue(block: Fields, list: string, name: string): unknown {
  if (NESTED_NAMED_LISTS.has(list)) {
    return withoutNestedName(block[list], list, name);
  }
  const field = NAMED_BINDING_LISTS.get(list);
  if (field === undefined) return block[list];
  return withoutName(block[list], field, name);
}

/**
 * `config` without the `list` entry called `name`, at the top level and in
 * the `env` blocks `environments` names (every block when omitted).
 */
export function withoutNamedEntry(
  config: Fields,
  list: string,
  name: string,
  environments?: readonly string[],
): Fields {
  const owned = NAMED_BINDING_LISTS.has(list) || NESTED_NAMED_LISTS.has(list);
  if (!owned) return config;
  const strip = (block: Fields): Fields =>
    Object.fromEntries(
      Object.entries({
        ...block,
        [list]: strippedValue(block, list, name),
      }).filter(([, value]) => value !== undefined),
    );
  const touches = (environment: string): boolean =>
    environments === undefined || environments.includes(environment);
  const env = config[ENV_FIELD];
  if (!isFields(env)) return strip(config);
  const blocks = Object.entries(env).map(([environment, block]) => {
    const stripped = isFields(block) && touches(environment);
    return [environment, stripped ? strip(block) : block];
  });
  return { ...strip(config), [ENV_FIELD]: Object.fromEntries(blocks) };
}

/**
 * `config` without each list's released entries, by list then name, at the
 * top level and in the `env` blocks anbase writes; any other block is the
 * project's and stays as it is.
 */
export function withoutNamedEntries(
  config: Fields,
  released: ReadonlyMap<string, readonly string[]>,
  environments: readonly string[],
): Fields {
  let fields = config;
  for (const [list, names] of released) {
    for (const name of names) {
      fields = withoutNamedEntry(fields, list, name, environments);
    }
  }
  return fields;
}
