/*!
 * Ported from pino-std-serializers 7.1.0 (lib/err.js, lib/err-helpers.js).
 *
 * Copyright Mateo Collina, David Mark Clements, James Sumners
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 * @license MIT
 */
export type ErrorLike = object & { message: string };

export type SerializedError = {
  type: string | undefined;
  message: string;
  stack: string;
  aggregateErrors?: unknown[];
  [key: string]: unknown;
};

export function isErrorLike(value: unknown): value is ErrorLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof value.message === "string"
  );
}

function causeOf(err: ErrorLike): ErrorLike | undefined {
  if (!("cause" in err)) return undefined;
  const cause: unknown =
    typeof err.cause === "function" ? err.cause() : err.cause;
  return isErrorLike(cause) ? cause : undefined;
}

function hasCauseFunction(err: ErrorLike): boolean {
  return "cause" in err && typeof err.cause === "function";
}

function stackOf(err: ErrorLike): string {
  return "stack" in err && typeof err.stack === "string" ? err.stack : "";
}

function stackWithCauses(err: ErrorLike, seen: Set<ErrorLike>): string {
  const stack = stackOf(err);
  if (seen.has(err)) return `${stack}\ncauses have become circular...`;
  const cause = causeOf(err);
  if (cause === undefined) return stack;
  seen.add(err);
  return `${stack}\ncaused by: ${stackWithCauses(cause, seen)}`;
}

function messageWithCauses(
  err: ErrorLike,
  seen: Set<ErrorLike>,
  skip = false,
): string {
  const message = skip ? "" : err.message;
  if (seen.has(err)) return `${message}: ...`;
  const cause = causeOf(err);
  if (cause === undefined) return message;
  seen.add(err);
  const verrorStyle = hasCauseFunction(err);
  const separator = verrorStyle ? "" : ": ";
  return `${message}${separator}${messageWithCauses(cause, seen, verrorStyle)}`;
}

function typeOf(err: ErrorLike): string | undefined {
  if (typeof err.constructor === "function") return err.constructor.name;
  return "name" in err && typeof err.name === "string" ? err.name : undefined;
}

function serializeValue(
  value: unknown,
  ancestors: ReadonlySet<ErrorLike>,
): unknown {
  return isErrorLike(value) ? serializeWithin(value, ancestors) : value;
}

function serializeWithin(
  err: ErrorLike,
  ancestors: ReadonlySet<ErrorLike>,
): SerializedError {
  const path = new Set(ancestors).add(err);
  const serialized: SerializedError = {
    type: typeOf(err),
    message: messageWithCauses(err, new Set()),
    stack: stackWithCauses(err, new Set()),
  };
  if ("errors" in err && Array.isArray(err.errors)) {
    serialized.aggregateErrors = err.errors.map((inner: unknown) =>
      serializeValue(inner, path),
    );
  }
  for (const key in err) {
    if (serialized[key] !== undefined) continue;
    const value: unknown = Reflect.get(err, key);
    if (!isErrorLike(value)) {
      serialized[key] = value;
    } else if (key !== "cause" && !path.has(value)) {
      serialized[key] = serializeWithin(value, path);
    }
  }
  return serialized;
}

/**
 * pino's Node build's `err` serializer (pino-std-serializers 7.1.0
 * lib/err.js, MIT), which pino's browser build replaces with a lossy one
 * (browser.js `asErrValue`: `msg` for `message`, no causes). Causes fold
 * into `message` and `stack`, as there. Tracks ancestors in a Set instead
 * of tagging the error with a symbol, so the caller's error is never
 * written to.
 */
export function serializeError(err: ErrorLike): SerializedError {
  return serializeWithin(err, new Set());
}
