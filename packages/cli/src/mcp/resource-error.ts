import { UNEXPECTED_FAILURE } from "@anbase/mcp";
import { resourceNotFound } from "@anbase/mcp/server";
import { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE, type CliErrorCode } from "../contract/codes";
import { errorCodeOf } from "../contract/error-map";
import { cliErrorHint } from "../contract/hints";

/** The JSON-RPC code MCP gives a `resources/read` that failed inside the server (server/resources, "Error Handling"). */
export const RESOURCE_INTERNAL_RPC_CODE = -32603;

/** What `error.data` holds on an internal failure: the CLI's stable code, as tool errors carry it, and what to do. */
export interface ResourceErrorData {
  code: CliErrorCode;
  hint?: string;
}

class ResourceReadError extends Error {
  readonly code = RESOURCE_INTERNAL_RPC_CODE;
  readonly data: ResourceErrorData;

  constructor(message: string, data: ResourceErrorData) {
    super(message);
    this.name = "ResourceReadError";
    this.data = data;
  }
}

function dataOf(error: unknown): ResourceErrorData {
  if (error instanceof CliError) return { code: error.code, hint: error.hint };
  const code = errorCodeOf(error);
  return { code, hint: cliErrorHint(code) };
}

/** Not found keeps the SDK's `{ uri }` data, so clients rebuild it as `ResourceNotFoundError`; the hint joins the message. */
function notFound(uri: string, message: string, hint?: string): Error {
  return resourceNotFound(
    uri,
    hint === undefined ? message : `${message} ${hint}`,
  );
}

/**
 * Runs a resource read, turning any failure into a JSON-RPC error: no
 * project is a resource-not-found (-32602, `data: { uri }`), anything else
 * -32603 with the CLI's code in `data`. An error with no code of its own gets
 * a fixed message, as tools do; its detail goes to `onUnexpected`.
 */
export async function readingResource<T>(
  uri: string,
  read: () => Promise<T>,
  onUnexpected: (error: unknown, source: string) => void,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const data = dataOf(error);
    if (data.code === CLI_ERROR_CODE.NOT_A_PROJECT && error instanceof Error) {
      throw notFound(uri, error.message, data.hint);
    }
    if (data.code !== CLI_ERROR_CODE.INTERNAL && error instanceof Error) {
      throw new ResourceReadError(error.message, data);
    }
    onUnexpected(error, uri);
    throw new ResourceReadError(UNEXPECTED_FAILURE.message, data);
  }
}
