import type { CallToolResult } from "@modelcontextprotocol/server";

export type StructuredPayload = Record<string, unknown>;

function asText(payload: unknown): CallToolResult["content"] {
  return [{ type: "text", text: JSON.stringify(payload, null, 2) }];
}

export function ok(payload: unknown): CallToolResult {
  return { content: asText(payload) };
}

/**
 * A result for a tool that declares an output schema: the payload as
 * `structuredContent`, and the same JSON as text for clients that read only
 * `content`.
 */
export function structuredOk(payload: StructuredPayload): CallToolResult {
  return { content: asText(payload), structuredContent: payload };
}

/**
 * With a `code`, the error says which one, so a caller can branch on it
 * rather than on the message. Text only: clients check `structuredContent`
 * against the tool's output schema even on an error, and `{ error, code }`
 * is not the shape a tool advertises for success.
 */
export function fail(message: string, code?: string): CallToolResult {
  return { content: asText({ error: message, code }), isError: true };
}

/** A command a caller can run next, or a tool it can call, after a failure. */
export interface ToolNextStep {
  when: string;
  tool?: string;
  arguments?: StructuredPayload;
  command?: string;
}

export interface ToolErrorInit {
  code: string;
  message: string;
  hint?: string;
  next?: readonly ToolNextStep[];
}

/**
 * An expected failure the model can act on: a stable code, what went wrong,
 * and what to do next, as `structuredContent` `{ ok: false, error, data }`.
 * The tool's output schema must accept that shape (clients check it on errors too).
 */
export function toolError(
  error: ToolErrorInit,
  data?: StructuredPayload,
): CallToolResult {
  const payload = { ok: false, error, data };
  return {
    content: asText(payload),
    structuredContent: payload,
    isError: true,
  };
}

/**
 * The code of every failure the server did not expect. Upper case like the
 * other machine codes MCP servers here return; @anbase/errors' lower-case
 * codes name HTTP-shaped client errors, which this is not.
 */
export const INTERNAL_FAILURE_CODE = "INTERNAL";

/** What a caller sees for any failure the server did not expect: the same code and message everywhere. */
export const UNEXPECTED_FAILURE = {
  code: INTERNAL_FAILURE_CODE,
  message: "The operation could not be completed.",
} as const satisfies ToolErrorInit;
