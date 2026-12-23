---
name: anbase-errors
description: Use when throwing or handling application errors in a Bun/TypeScript backend, when mapping an error to an HTTP status code, when designing a wire error response shape for an API, when a validation failure needs a 422 with field-level issues, when a rate limiter needs a 429 with retryAfterMs, or when asking "what error classes do we use" / "how do we shape API error responses" - @anbase/errors is the framework-agnostic typed AppError hierarchy and the one seam (toErrorBody/statusFor) between a caught error and a wire response, and must be used instead of throwing plain Error or inventing a new error shape per service.
---

# @anbase/errors

Framework-agnostic error taxonomy: a typed `AppError` hierarchy mapped to HTTP status, plus `toErrorBody`/`statusFor` - the one seam between a caught error and a wire response.

See the `anbase` skill for how to install it and how to propose changes. `@anbase/elysia`'s error plugin is the Elysia adapter for this package - use that at the framework boundary in an Elysia app rather than reimplementing the `onError` wiring.

## Class hierarchy

All extend `AppError` (itself extends `Error`), from `src/app-error.ts`. Each carries a `code: ErrorCode` and `status: number` derived automatically from the code via `STATUS_FOR_CODE`:

| Class | Code | Status | Extra field |
|---|---|---|---|
| `BadRequestError` | `bad_request` | 400 | - |
| `UnauthenticatedError` | `unauthenticated` | 401 | - |
| `PaymentRequiredError` | `payment_required` | 402 | - |
| `ForbiddenError` | `forbidden` | 403 | - |
| `NotFoundError` | `not_found` | 404 | - |
| `MethodNotAllowedError` | `method_not_allowed` | 405 | `allowed: readonly string[] \| undefined` |
| `ConflictError` | `conflict` | 409 | - |
| `ContentTooLargeError` | `content_too_large` | 413 | - |
| `UnsupportedMediaTypeError` | `unsupported_media_type` | 415 | `accepted: readonly string[] \| undefined` |
| `UnprocessableError` | `unprocessable` | 422 | `issues: readonly ValidationIssue[]` |
| `RateLimitedError` | `rate_limited` | 429 | `retryAfterMs: number \| undefined` |
| `ProviderFailureError` | `provider_failure` | 502 | - |
| `NotImplementedError` | `not_implemented` | 501 | - |

`ErrorCode` also includes `"internal"` (500) - not a class, it's the fallback code `toErrorBody` assigns to anything that isn't an `AppError`. `not_implemented` (501) is distinct from `provider_failure` (502): a feature deliberately not built yet, not an upstream failing. `ValidationIssue = { path: string; message: string }`. `ERROR_CODES` is the `as const` list backing `ErrorCode`; `STATUS_FOR_CODE` is the exported code-to-status map.

Every subclass constructor takes an optional `message` (each has a sensible default, e.g. `NotFoundError` defaults to `"The requested resource was not found."`), then an optional trailing `detail?: ErrorDetail`; `error.name` is set to the concrete subclass name (`new.target.name`), not `"AppError"`. `MethodNotAllowedError`'s `allowed` is its own leading argument (`new MethodNotAllowedError(allowed?, message?, detail?)`), since - unlike `detail` - every instance of a 405 needs it for the `Allow` header (RFC 9110 §15.5.6), not just some. `UnsupportedMediaTypeError` takes `accepted` the same way (`new UnsupportedMediaTypeError(accepted?, message?, detail?, code?)`), for the `Accept` header of a 415.

## Upload and body limits: 413 and 415

Throw `ContentTooLargeError` (413, RFC 9110 section 15.5.14: "the request content is larger than the server is willing or able to process") when a body or file is over the route's limit, and `UnsupportedMediaTypeError` (415, section 15.5.16: the content "is in a format not supported by this method on the target resource", whether judged from `Content-Type`, `Content-Encoding` or by inspecting the data) when its type is refused. Do not use `UnprocessableError` (422) for either: a client cannot then tell "too large" or "wrong type" from a validation failure by status.

`ContentTooLargeError` takes the standard `(message?, detail?, code?)` arguments; `UnsupportedMediaTypeError` takes `accepted` first, like `MethodNotAllowedError`'s `allowed`, and has its own options-object factories (`makeUnsupportedMediaType`, `throwUnsupportedMediaType`, since `makeAppError` takes only the standard shape). A project keeps its own stable code and puts the limit in `detail`:

```ts
import { ContentTooLargeError, throwUnsupportedMediaType } from "@anbase/errors";

if (file.size > MAX_UPLOAD_BYTES) {
  throw new ContentTooLargeError("The file is larger than 10 MB.", { maxBytes: MAX_UPLOAD_BYTES }, "files.too_large");
}
if (!ACCEPTED_TYPES.includes(file.type)) {
  throwUnsupportedMediaType({ accepted: ACCEPTED_TYPES, code: "files.type_not_accepted" });
}
// wire: 413 { code: "files.too_large", message: "The file is larger than 10 MB.", detail: { maxBytes: 10485760 }, ... }
// wire: 415 { code: "files.type_not_accepted", ... } with Accept: image/png, image/jpeg (through @anbase/elysia)
```

| Class | Default message | Default code |
|---|---|---|
| `ContentTooLargeError` | `The request content is too large.` | `content_too_large` |
| `UnsupportedMediaTypeError` | `The request content is in an unsupported format.` | `unsupported_media_type` |

- Enforcing the limit is the route's or the server's job, not this package's. `Bun.serve`'s own `maxRequestBodySize` answers 413 itself before any handler runs, with no `ErrorBody`.
- `accepted` becomes the 415's `Accept` header (RFC 9110 §15.5.16) through `@anbase/elysia`'s error plugin, joined with `, `; with none, no `Accept` is sent. A refused content coding (`Content-Encoding`) calls for `Accept-Encoding` instead, which the error does not set: set it on the response in the route.
- `ContentTooLargeError` has no limit field: no standard response header carries the size limit (RFC 9110 names only `Retry-After`, for a temporary 413), so the limit goes in `detail`. Set `Retry-After` in the route when the condition is temporary.
- `Accept-Post` is not sent: it is defined by W3C Linked Data Platform 1.0 §7.1 for `OPTIONS` responses about `POST`, while RFC 9110 names `Accept` for a 415.
- `@anbase/elysia`'s error plugin and `@anbase/mcp`'s tool guard treat both as client errors (status under 500): the message is shown, nothing is logged as a failure.

### `detail` - structured payload beyond the message

`ErrorDetail = Readonly<Record<string, JsonValue>>`, an optional trailing constructor argument on **every** `AppError` subclass, not only the ones with their own named field:

```ts
throw new ForbiddenError("You cannot grant that permission.", {
  missingPermissions: ["workflow:publish"],
});
```

Use this when a client needs to branch on *why* a status fired beyond the status itself - which permissions were missing on a 403, which field collided on a 409, which id was missing among several on a 404 - without putting that structure in the message string, which is a UI surface that gets reworded. `issues`/`retryAfterMs` stay exactly as they are; `detail` is for every other subclass, and for anything beyond what those two already express.

## Usage

```ts
import { NotFoundError, toErrorBody, statusFor } from "@anbase/errors";

throw new NotFoundError(`Invoice ${id} not found`);

// at the framework boundary
const body = toErrorBody(caught, requestId);
const status = statusFor(caught);
```

`ErrorBody = { code: ErrorCode; message: string; requestId: string; issues: readonly ValidationIssue[] | undefined; retryAfterMs: number | undefined; detail: ErrorDetail | undefined }`. `issues`/`retryAfterMs` are populated only for `UnprocessableError`/`RateLimitedError`; `detail` is populated for any `AppError` that was constructed with one. All three are `undefined` for an unclassified error - `toErrorBody` never repeats an unexpected exception's own content back to the wire.

From `tests/errors.test.ts` - what `toErrorBody` guarantees for an unclassified error:

```ts
const body = toErrorBody(new Error("db password was wrong"), "req_2");
// body.code === "internal"
// body.message === "Something went wrong."  (never repeats the original message)
```

```ts
const issues = [{ path: "email", message: "invalid" }];
const body = toErrorBody(new UnprocessableError(issues), "req_3");
// body.issues === issues

const body2 = toErrorBody(new RateLimitedError(2000), "req_4");
// body2.retryAfterMs === 2000
```

## Common mistakes

| Mistake | Fix |
|---|---|
| Throwing a plain `Error` or a raw string for an expected failure | Throw the matching `AppError` subclass so it carries a `code`/`status` and maps correctly at the boundary |
| Returning `error.message` from an unclassified caught error straight to the client | Route every caught error through `toErrorBody` - it collapses anything that isn't an `AppError` to the generic `"Something went wrong."` message so a driver error, stack frame, or secret never reaches the wire |
| Hardcoding HTTP status numbers next to a thrown error | Use `statusFor(error)` (or the class's own `.status`) instead of a magic number - it's derived from `STATUS_FOR_CODE`, one source of truth |
| Adding a new error "kind" as a bare string instead of extending `AppError` / adding to `ERROR_CODES` | New error kinds belong as a new `AppError` subclass with a code added to `ERROR_CODES`/`STATUS_FOR_CODE`, not a string literal compared with `===` |
| Reimplementing an Elysia `onError` handler by hand | Use `@anbase/elysia`'s error plugin, which already adapts `toErrorBody`/`statusFor` for Elysia |

## Don't hand-roll this

Don't invent a per-service error class hierarchy or a bespoke `{ error: string }` wire shape - use `@anbase/errors` so every service in the workspace returns the same `ErrorBody` shape and status mapping.
