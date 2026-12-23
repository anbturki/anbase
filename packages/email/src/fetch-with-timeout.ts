import { EmailTimeoutError } from "./errors";

// AbortSignal.timeout aborts with a "TimeoutError" DOMException
// (dom.spec.whatwg.org/#dom-abortsignal-timeout), which fetch rejects with.
const TIMEOUT_ERROR_NAME = "TimeoutError";

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === TIMEOUT_ERROR_NAME;
}

/** The signal also bounds reading the body; a timeout before the response arrives throws `EmailTimeoutError`. */
export async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (isTimeout(error)) throw new EmailTimeoutError(timeoutMs);
    throw error;
  }
}
