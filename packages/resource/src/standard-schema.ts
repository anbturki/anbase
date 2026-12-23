import type { StandardSchemaV1 } from "@standard-schema/spec";

export type { StandardSchemaV1 };

/** What a resource's create and update bodies are validated with: any Standard Schema (zod 4, valibot, arktype). */
export interface ResourceSchemas<Create, Update> {
  readonly create: StandardSchemaV1<unknown, Create>;
  readonly update: StandardSchemaV1<unknown, Update>;
}
