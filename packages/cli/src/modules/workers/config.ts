import {
  DEFAULT_KEY_LAYOUT,
  KEY_FORMAT,
  selectKeyEditor,
} from "@anbase/scaffold";
import type { WorkerSettings } from "./answers";
import {
  CONTAINERS_FIELD,
  DURABLE_OBJECTS_FIELD,
  ENV_FIELD,
  SEND_EMAIL_FIELD,
  WORKER_BINDING_FIELDS,
} from "./bindings";
import {
  FIELD_MERGED_LISTS,
  mergeNamedList,
  mergeNestedNamedList,
  NAMED_BINDING_LISTS,
  NESTED_NAMED_LISTS,
} from "./named-lists";

export type WranglerFields = Record<string, unknown>;

/** Written at the top level, and in an environment only when the answers override it there. */
export const OBSERVABILITY_FIELD = "observability";

/** The bindings anbase writes at the top level and in each `env.<e>` block. */
export const MANAGED_BINDING_FIELDS: readonly string[] = [
  ...WORKER_BINDING_FIELDS,
  SEND_EMAIL_FIELD,
  DURABLE_OBJECTS_FIELD,
  CONTAINERS_FIELD,
];

// anbase's in an environment only while the answers write it; otherwise a
// block there is the project's, kept as it is.
const OPTIONAL_ENVIRONMENT_FIELDS = [OBSERVABILITY_FIELD];

function environmentKeys(wanted: WranglerFields): ManagedKeys {
  const optional = OPTIONAL_ENVIRONMENT_FIELDS.filter(
    (field) => wanted[field] !== undefined,
  );
  return { leading: [], trailing: [...optional, ...MANAGED_BINDING_FIELDS] };
}

export function isRecord(value: unknown): value is WranglerFields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The `env` block: each environment gets exactly the bindings `bindingsFor` returns for it. */
export function environmentBlocks(
  environments: readonly string[],
  bindingsFor: (environment: string) => WranglerFields,
): WranglerFields | undefined {
  if (!environments.length) return undefined;
  const blocks: WranglerFields = {};
  for (const environment of environments) {
    blocks[environment] = bindingsFor(environment);
  }
  return blocks;
}

/** `workers_dev`/`preview_urls` are inheritable, so they are written once, at the top level. */
export function subdomainFields(settings: WorkerSettings): WranglerFields {
  return {
    workers_dev: settings.workersDev,
    preview_urls: settings.previewUrls,
  };
}

/** The editor every wrangler.jsonc write goes through, so comments and layout survive. */
export const WRANGLER_EDITOR = selectKeyEditor(KEY_FORMAT.jsonc);

/** A whole new file; `indent` is the edit layer's default unless a caller keeps a file's own. */
export function wranglerJson(
  config: WranglerFields,
  indent: string = DEFAULT_KEY_LAYOUT.indent,
): string {
  return `${JSON.stringify(config, null, indent)}\n`;
}

function recordAt(parent: WranglerFields, key: string, where: string) {
  const value = parent[key];
  if (value === undefined) return {};
  if (!isRecord(value)) {
    throw new Error(`${where}.${key} is not an object; fix it, then re-run.`);
  }
  return value;
}

/** The keys anbase writes in one object: `leading` before the project's own keys, `trailing` after. */
export interface ManagedKeys {
  readonly leading: readonly string[];
  readonly trailing: readonly string[];
}

/**
 * Sets the keys anbase generates in a wrangler config the project may have
 * added its own keys to (routes, vars, kv_namespaces, triggers...), which
 * are all kept. A managed key set to undefined is removed. The project's
 * keys sit between the leading and trailing managed ones, where `upgrade`'s
 * line merge keeps them apart from the managed keys that change most.
 * Objects on both sides merge the same way, one level down.
 */
export function mergeWranglerConfig(
  current: WranglerFields,
  generated: WranglerFields,
  keys: ManagedKeys,
  where: string,
): WranglerFields {
  const { leading, trailing } = keys;
  const managed = [...leading, ...trailing];
  const own = Object.entries(current).filter(([key]) => !managed.includes(key));
  const managedEntries = (list: readonly string[]) =>
    list
      .map((key): [string, unknown] => [
        key,
        mergedValue(current, generated, key, where),
      ])
      .filter(([, value]) => value !== undefined);
  // Entries, not assignments: a parsed file may carry a "__proto__" key.
  return Object.fromEntries([
    ...managedEntries(leading),
    ...own,
    ...managedEntries(trailing),
  ]);
}

function mergedValue(
  current: WranglerFields,
  generated: WranglerFields,
  key: string,
  where: string,
): unknown {
  const next = generated[key];
  if (key === ENV_FIELD) return mergeEnvironments(current, next, where);
  const nameField = NAMED_BINDING_LISTS.get(key);
  if (nameField !== undefined) {
    return mergeNamedList(
      current[key],
      next,
      nameField,
      FIELD_MERGED_LISTS.has(key),
    );
  }
  if (NESTED_NAMED_LISTS.has(key)) {
    return mergeNestedNamedList(current[key], next, key);
  }
  const existing = current[key];
  if (isRecord(existing) && isRecord(next)) {
    return mergeWranglerConfig(
      existing,
      next,
      { leading: [], trailing: Object.keys(next) },
      `${where}.${key}`,
    );
  }
  return next;
}

// An environment the answers do not list is the project's, left as it is.
function mergeEnvironments(
  current: WranglerFields,
  generated: unknown,
  where: string,
): WranglerFields | undefined {
  const existing = recordAt(current, ENV_FIELD, where);
  const wanted = isRecord(generated) ? generated : {};
  const blockWhere = `${where}.${ENV_FIELD}`;
  const blocks = new Map(Object.entries(existing));
  for (const name of Object.keys(wanted)) {
    const wantedBlock = recordAt(wanted, name, blockWhere);
    const block = mergeWranglerConfig(
      recordAt(existing, name, blockWhere),
      wantedBlock,
      environmentKeys(wantedBlock),
      `${blockWhere}.${name}`,
    );
    blocks.set(name, block);
  }
  return blocks.size ? Object.fromEntries(blocks) : undefined;
}
