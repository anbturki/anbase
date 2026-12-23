# @anbase/errors

Framework-agnostic error taxonomy: a typed `AppError` hierarchy mapped to HTTP
status, plus `toErrorBody` - the one seam between a caught error and a wire
response.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Usage

```ts
import { NotFoundError, toErrorBody, statusFor } from "@anbase/errors";

throw new NotFoundError(`Invoice ${id} not found`);

// at the framework boundary
const body = toErrorBody(caught, requestId);
const status = statusFor(caught);
```

`UnprocessableError` carries `issues`, `RateLimitedError` carries
`retryAfterMs`; both surface on the wire body when present. Any `AppError`
subclass can also carry a generic `detail: Readonly<Record<string, JsonValue>>`
as an optional trailing constructor argument, for structure that doesn't
belong in the message string:

```ts
throw new ForbiddenError("You cannot grant that permission.", {
  missingPermissions: ["workflow:publish"],
});
```

`PaymentRequiredError` (402), `MethodNotAllowedError` (405, carries
`allowed` for the `Allow` header RFC 9110 §15.5.6 requires),
`ContentTooLargeError` (413, §15.5.14) and `UnsupportedMediaTypeError` (415,
§15.5.16, carries `accepted` for the `Accept` header) complete the taxonomy;
the last two are for upload endpoints that refuse a body over their limit or
of a type they do not accept.

Anything that isn't an `AppError` - an unclassified exception, a driver
error - maps to a generic `internal` (500) body and its own message (or
detail) is never repeated back to a caller.

`@anbase/elysia`'s error plugin is the Elysia adapter for this package.
