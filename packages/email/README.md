# @anbase/email

A transactional email port: `send(to, subject, html)`, with Cloudflare Email
Service adapters (REST, with a request timeout, and the Workers `send_email`
binding), a logging dev-fallback, `withEmailIdempotency` for retried sends,
and `renderEmail`/`defineEmailTemplate` for escaped html plus a plain-text
part with dark mode and RTL. The `anbase-email` skill documents every option.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Usage

```ts
import { createEmailPort } from "@anbase/email";
import { createLogger } from "@anbase/logger";

const logger = createLogger({ name: "app" });

const email = createEmailPort(
  {
    provider: "cloudflare",
    config: {
      accountId: "...",
      apiToken: "...",
      fromAddress: "noreply@example.com",
      fromName: "Example",
    },
  },
  logger,
);

const { messageId } = await email.send({
  to: "user@example.com",
  subject: "Your code",
  html: "<p>123456</p>",
  text: "123456",
});
```

Pass `{ provider: "logging" }` instead to fall back to a dev-mode adapter that
logs `to`/`subject` (never the `html` body) and resolves without sending
anything - the choice is data the caller resolves once, not read from the
environment inside this package.

## Per-send overrides

`from`, `replyTo` and `headers` are optional on every send, so a caller that
sends on behalf of several senders does not need one port per sender:

```ts
await email.send({
  to: "user@example.com",
  subject: "Your code",
  html: "<p>123456</p>",
  from: { address: "team@other.example", name: "Other Sender" },
  replyTo: "support@other.example",
  headers: {
    "List-Unsubscribe": "<https://other.example/u/abc>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
});
```

`headers` is passed through verbatim, which is what makes RFC 8058 one-click
unsubscribe expressible without a port change.

Three details worth knowing:

- **`replyTo` is `reply_to` on the wire.** Cloudflare's REST API uses
  snake_case here while its Workers binding uses camelCase. The port keeps
  camelCase and the adapter translates, so the mistake is not available to you.
- **Custom headers are allowlisted, and a disallowed one rejects the whole
  send** rather than being stripped. `From`/`To`/`Cc`/`Bcc`/`Subject`/`Reply-To`
  are rejected inside `headers`; use the first-class fields. Any `X-` header is
  fine. Unknown top-level fields are rejected too, so a misspelling fails the
  request rather than silently dropping the feature. Every rejection is total
  and happens before anything is queued, so `EmailSendError` means nothing was
  sent and a retry cannot double-deliver - though a schema problem and a
  disallowed header answer with different codes, so branch on failure rather
  than on a code.
- **A non-TLS `List-Unsubscribe` URI is accepted by the API even though RFC 8058
  requires HTTPS**, and even though Cloudflare's own docs claim it is rejected.
  Validate the scheme where you build the header; the transport will not.
- **`messageId` may be `null`.** Cloudflare returns a `result.message_id` its
  own reference does not document, so the type does not promise one. Delivery
  events (`message.delivered`/`bounced`/`complained`) key on it, so persist it
  when it is there.
- **A permanently bounced recipient still answers with HTTP 200** - Cloudflare
  lists it in `result.permanent_bounces` instead of `delivered`/`queued`
  rather than returning a non-`ok` status. The adapter checks the body for
  this and throws `EmailRejectedError` (also thrown if the recipient is
  absent from all three lists); `response.ok` alone is not evidence of
  delivery.

## Adapters

| Provider | Behavior |
|---|---|
| `cloudflare` | POSTs to the Cloudflare Email Service REST API |
| `logging` | Logs the envelope via the injected `Logger` and never sends |

On a failed Cloudflare send, `EmailSendError` carries only the HTTP status -
never the response body, which can echo the request (including the bearer
token) back to the caller. `EmailRejectedError` is thrown separately, on a
200 response the recipient was not actually accepted for.

## Templates

```ts
import { renderEmail } from "@anbase/email";

const rendered = renderEmail(
  {
    subject: "Sign in",
    blocks: [
      { kind: "code", code: "482913", label: "Your code" },
      { kind: "button", href: "https://example.com/auth/sign-in-link?token=...", label: "Sign in" },
    ],
  },
  { locale: { lang: "ar", dir: "rtl" } },
);
await email.send({ to: "user@example.com", ...rendered });
```

A ready-made sign-in message (a code, a button, or both):

```ts
import { signInEmailTemplate } from "@anbase/email";

const signIn = signInEmailTemplate({ appName: "Example" });
const message = await signIn.render({ code: "482913", link, expiresInSeconds: 600 });
await email.send({ to: "user@example.com", ...message });
```

## Idempotency

```ts
import { memoryEmailIdempotencyStore, withEmailIdempotency } from "@anbase/email";

const once = withEmailIdempotency(email, { store: memoryEmailIdempotencyStore() });
await once.send({ to, subject, html, idempotencyKey: `${notificationId}:email` });
```

`idempotencyTtlMs` on one send keeps its key longer or shorter than the
decorator's `ttlMs`. Templates take `colorSchemes: ["light"]` for a
light-only message, `colorSchemes: []` for no color-scheme metas or
stylesheet at all, and `text: { link, divider }` for the plain-text wording.
