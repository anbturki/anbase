import type { CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type ToolBehaviour, toolAnnotations } from "./annotations";
import { ok, type StructuredPayload, structuredOk } from "./result";
import type { ToolRegistration } from "./sdk-register";

export interface ToolSpec<
  Input extends z.ZodTypeAny,
  Output extends z.ZodTypeAny | undefined = undefined,
> {
  name: string;
  title: string;
  description: string;
  input: Input;
  /** An object schema is also advertised as the tool's `outputSchema`, and the result carries `structuredContent`. */
  output?: Output;
  /** Sets every annotation hint; without it the tool advertises none and clients assume the spec's defaults. */
  behaviour?: ToolBehaviour;
  /**
   * Advertise an object `output` as `outputSchema` and return `structuredContent`.
   * Default: true when `output` is an object schema. `false` keeps the text-only
   * results earlier releases returned.
   */
  structured?: boolean;
}

function isObjectSchema(
  schema: z.ZodTypeAny | undefined,
): schema is z.ZodObject {
  return schema instanceof z.ZodObject;
}

function isPayload(value: unknown): value is StructuredPayload {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function presentStructured(value: unknown): CallToolResult {
  return isPayload(value) ? structuredOk(value) : ok(value);
}

export interface PreparedTool<Input extends z.ZodTypeAny> {
  config: ToolRegistration<Input>;
  /** Turns a produced value into the result the spec advertises. */
  present: (value: unknown) => CallToolResult;
  /** Parses a produced value with `output`, when there is one. */
  check: (value: unknown) => unknown;
}

/** What every registration of a `ToolSpec` needs, whatever transport serves it. */
export function prepareTool<
  Input extends z.ZodTypeAny,
  Output extends z.ZodTypeAny | undefined,
>(spec: ToolSpec<Input, Output>): PreparedTool<Input> {
  const advertised = spec.structured ?? true;
  const outputSchema =
    advertised && isObjectSchema(spec.output) ? spec.output : undefined;
  return {
    config: {
      title: spec.title,
      description: spec.description,
      inputSchema: spec.input,
      outputSchema,
      annotations: spec.behaviour && toolAnnotations(spec.behaviour),
    },
    present: outputSchema ? presentStructured : ok,
    check: (value) => (spec.output ? spec.output.parse(value) : value),
  };
}
