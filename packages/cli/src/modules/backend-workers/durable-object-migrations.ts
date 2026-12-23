import {
  DURABLE_OBJECT_STORAGE,
  type DurableObjectSpec,
  type DurableObjectStorage,
} from "./durable-object-kinds";

/** wrangler's top-level key; environments inherit it (wrangler-dist/cli.js normalizeAndValidateEnvironment). */
export const MIGRATIONS_FIELD = "migrations";

// config-schema.json DurableObjectMigration: the class lists a migration
// creates a class with, by storage backend.
const CREATED_BY: Readonly<Record<DurableObjectStorage, string>> = {
  [DURABLE_OBJECT_STORAGE.sqlite]: "new_sqlite_classes",
  [DURABLE_OBJECT_STORAGE.kv]: "new_classes",
};

const MOVES = ["renamed_classes", "transferred_classes"] as const;
const DELETED = "deleted_classes";
const TAG = "tag";

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function movedTo(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((move) =>
    isFields(move) && typeof move.to === "string" ? [move.to] : [],
  );
}

/** The classes the migrations leave in place, in the order they run. */
function liveClasses(migrations: readonly unknown[]): Set<string> {
  const live = new Set<string>();
  for (const migration of migrations) {
    if (!isFields(migration)) continue;
    const created = Object.values(CREATED_BY).flatMap((field) =>
      strings(migration[field]),
    );
    const moved = MOVES.flatMap((field) => movedTo(migration[field]));
    for (const name of [...created, ...moved]) live.add(name);
    for (const name of strings(migration[DELETED])) live.delete(name);
  }
  return live;
}

function tagsOf(migrations: readonly unknown[]): Set<string> {
  const tags = new Set<string>();
  for (const migration of migrations) {
    if (isFields(migration) && typeof migration[TAG] === "string") {
      tags.add(migration[TAG]);
    }
  }
  return tags;
}

// A class's own migration is tagged with its name; another migration may
// already hold that tag, so a suffix keeps it unique.
function uniqueTag(className: string, taken: Set<string>): string {
  let tag = className;
  for (let suffix = 2; taken.has(tag); suffix++) tag = `${className}-${suffix}`;
  taken.add(tag);
  return tag;
}

/**
 * The project's migrations, each kept as it is and in its place, plus one
 * appended per declared class no migration creates yet. Migrations are
 * append-only: a deployed Worker records the last tag it ran. Without
 * declared classes the project's value is left exactly as it is.
 */
export function migrationsFor(
  objects: readonly DurableObjectSpec[],
  current: unknown,
): unknown {
  if (!objects.length) return current;
  const existing: unknown[] = Array.isArray(current) ? [...current] : [];
  const live = liveClasses(existing);
  const taken = tagsOf(existing);
  for (const spec of objects) {
    if (live.has(spec.className)) continue;
    existing.push({
      [TAG]: uniqueTag(spec.className, taken),
      [CREATED_BY[spec.storage]]: [spec.className],
    });
  }
  return existing.length ? existing : undefined;
}
