import type { Table } from "drizzle-orm";
import { type BuildSchema, createSchemaFactory } from "drizzle-zod";
import type { z } from "zod";

/** JSON carries dates as ISO strings, so date columns coerce them back into `Date`s. */
export const RESOURCE_SCHEMA_COERCE = { date: true } as const;
type Coerce = typeof RESOURCE_SCHEMA_COERCE;

const factory = createSchemaFactory({ coerce: RESOURCE_SCHEMA_COERCE });

/** The columns a request body may never set: the id, the scope, the timestamps. */
export type ManagedColumns<T extends Table> = Partial<
  Record<keyof T["_"]["columns"] & string, true>
>;

export interface ResourceSchemaOptions<
  T extends Table,
  M extends ManagedColumns<T>,
> {
  readonly managed: M;
}

/** The drizzle-zod schema kinds a body is built from. */
const BODY_SCHEMA_KINDS = ["insert", "update"] as const;
type BodySchemaKind = (typeof BODY_SCHEMA_KINDS)[number];

type ShapeOf<Kind extends BodySchemaKind, T extends Table> = BuildSchema<
  Kind,
  T["_"]["columns"],
  undefined,
  Coerce
>["shape"];

type Unmanaged<Shape extends z.core.$ZodShape, M> = {
  [K in keyof Shape as K extends keyof M ? never : K]: Shape[K];
};

// drizzle-zod builds its objects with this config; spelled without `{}`.
type NoKeys = Record<never, never>;

type BodySchema<Shape extends z.core.$ZodShape, M> = z.ZodObject<
  Unmanaged<Shape, M>,
  { out: NoKeys; in: NoKeys }
>;

export interface DrizzleResourceSchemas<
  T extends Table,
  M extends ManagedColumns<T>,
> {
  readonly create: BodySchema<ShapeOf<"insert", T>, M>;
  readonly update: BodySchema<ShapeOf<"update", T>, M>;
}

/**
 * The create and update body schemas of a drizzle table, through
 * `drizzle-zod`: every column but the managed ones, update all optional.
 * Both are zod objects, so they strip keys they do not know and a project
 * can `.extend()` or `.refine()` them; both are Standard Schemas, which is
 * what `createResourceRoutes` takes.
 */
export function createResourceSchemas<
  T extends Table,
  const M extends ManagedColumns<T>,
>(table: T, options: ResourceSchemaOptions<T, M>): DrizzleResourceSchemas<T, M>;
// drizzle-zod cannot omit keys of a generic table's schema, so the
// implementation works on the base table type and the signature above
// gives the result the table's own types.
export function createResourceSchemas(
  table: Table,
  options: ResourceSchemaOptions<Table, Record<string, true>>,
) {
  return {
    create: factory.createInsertSchema(table).omit(options.managed),
    update: factory.createUpdateSchema(table).omit(options.managed),
  };
}
