---
name: anbase-email
description: 'Use `@anbase/email` to send transactional email (OTP codes, magic links, notifications) through a provider-agnostic port, with a Cloudflare Email Service REST adapter (with a request timeout), a Workers `send_email` binding adapter, a dev-mode logging fallback that never actually sends, idempotency keys for retried sends, and an escaped-by-default template layer (html plus plain-text part, dark mode, RTL). Load when asked to "send an email", "add email to my Worker/service", "transactional email port", "dev email fallback", "send_email binding", "email idempotency key", "email template", "plain-text email part", "RTL email", or when wiring Cloudflare Email Service''s REST API by hand - this package already knows the correct request shape. Critical detail: the Cloudflare Email Service REST API''s `from` field is an OBJECT (`{ address, name? }`), never a plain string, and this package''s own tests pin the correct shape.'
---

# @anbase/email

A transactional email port: `send(to, subject, html)`, with Cloudflare Email
Service adapters (REST and the Workers `send_email` binding), a logging
dev-fallback, an idempotency decorator for retried sends, and a
dependency-free template layer that renders escaped html and a plain-text
part from the same blocks.

See the `anbase` skill for how to install it and how to propose changes.

## Port and adapters

- Port: `EmailPort` (`src/email-port.ts`) - one method, `send(input: SendEmailInput): Promise<SendEmailResult>`.
- `SendEmailInput` - `{ to, subject, html }` plus optionals: `text?`,
  `from?: EmailAddress`, `replyTo?`, `headers?: Record<string, string>`,
  `idempotencyKey?` and `idempotencyTtlMs?` (see "Idempotency keys"
  below), `timeoutMs?`.
- `SendEmailResult` - `{ messageId: string | null }`.
- `EmailAddress` - `{ address: string; name?: string }`.
- Adapters (`src/adapters/`, one file each):
  - `cloudflareEmailAdapter(config: CloudflareEmailConfig): EmailPort` - `config` is `{ accountId, apiToken, fromAddress, fromName?, timeoutMs?, apiBaseUrl? }`. POSTs to the Cloudflare Email Service REST API. Throws `InvalidEmailConfigError` at construction when `accountId`, `apiToken` or `fromAddress` is empty or blank, or `timeoutMs` is not a positive whole number, so a half-configured provider fails at startup instead of on the first send.
  - `cloudflareBindingEmailAdapter(config: CloudflareBindingEmailConfig): EmailPort` - `config` is `{ binding, fromAddress, fromName? }`, where `binding` is a Worker's `send_email` binding (`env.EMAIL`). Sends with no API token. See "Workers `send_email` binding" below.
  - `loggingEmailAdapter(logger: Logger): EmailPort` - logs `to`/`subject` via `@anbase/logger`'s `Logger` and resolves without sending anything. Never throws.
- Selection: `createEmailPort(config: EmailConfig, logger: Logger): EmailPort` in `src/select-email-port.ts` - the caller resolves the provider once (e.g. from its own env/config), this package never reads `process.env` internally. `EmailProvider` is `"cloudflare" | "cloudflare-binding" | "logging"` (`EMAIL_PROVIDERS` as-const array); `EmailConfig` is the discriminated union `{ provider: "cloudflare"; config: CloudflareEmailConfig } | { provider: "cloudflare-binding"; config: CloudflareBindingEmailConfig } | { provider: "logging" }`.
- `createRequestScopedEmailPort({ fallback })` from the `@anbase/email/request-scope` subpath - one port per Worker request (see below).
- `EmailSendError` - thrown on a non-`ok` Cloudflare response, carrying **only the HTTP status** (`error.status`), never `response.text()` or `response.json()`.
- `EmailRejectedError` - thrown on a `200` response the recipient was not actually accepted for (see "A 200 does not mean delivered" below). Its message names no address: error messages end up in logs.
- `EmailTimeoutError` - the provider did not answer within `timeoutMs` (`error.timeoutMs`); the outcome is unknown (see "Timeouts" below).
- `InvalidEmailConfigError` - an adapter refused its config at construction.
- `InvalidEmailMessageError` - an adapter refused a message before sending it: a line break in `subject` or in the sender name (`from.name`, or the adapter's `fromName`), which would start a new header line (RFC 5322 section 2.2).
- `EmailBindingSendError` - the `send_email` binding threw; carries only its `code` (`E_SENDER_NOT_VERIFIED`, `E_RECIPIENT_NOT_ALLOWED`, ...), never its message, which can name the addresses.

- `withEmailIdempotency(port, { store, ... })` and the stores
  `memoryEmailIdempotencyStore`, `cacheEmailIdempotencyStore` (see
  "Idempotency keys").
- `renderEmail`, `defineEmailTemplate`, `EmailTemplate<Props>`,
  `escapeHtml`, `DEFAULT_EMAIL_THEME` (see "Templates").

All of the above are re-exported from the package root, except
`createRequestScopedEmailPort` (`@anbase/email/request-scope`).

## The `from` field is an object, not a string

Cloudflare Email Service's REST API (`POST
https://api.cloudflare.com/client/v4/accounts/{accountId}/email/sending/send`)
takes `from` as `{ address: string; name?: string }`, not a plain email
string. `src/adapters/cloudflare.ts`'s `CloudflareEmailRequestBody`
pins the correct shape, and `tests/cloudflare.test.ts` asserts the exact
posted body includes `from: { address, name }` (or `from: { address }` alone
when `fromName` is omitted). Never write `from: config.fromAddress` as a bare
string when adding to or copying this adapter.

## `replyTo` on the port is `reply_to` on the wire

Cloudflare's two send surfaces disagree: the REST API takes `reply_to`
(snake_case), the Workers binding takes `replyTo`. The port keeps camelCase and
`src/adapters/cloudflare.ts` is the only place that translates, so no future
adapter inherits Cloudflare's spelling.

Confirmed against the live API, not just docs: `replyTo` is rejected with
`10001 email.sending.error.invalid_request_schema` and nothing sends, while
`reply_to` queues. The REST reference page documents neither casing; only
[Cloudflare's skills repo](https://github.com/cloudflare/skills/blob/main/skills/cloudflare-email-service/references/rest-api.md)
says snake_case, and it is right.

## This endpoint rejects unknown fields rather than ignoring them

A bogus top-level field (`zzz_definitely_not_a_field`) answers `10001
invalid_request_schema` and sends nothing. That is the good failure mode, and
it is worth knowing before adding a field: a misspelling costs a rejected
request on the first send, not a silently dropped feature in production.

**The rejection is total and pre-send, which is what makes it safe to retry.**
Across three malformed probes - an unknown top-level field, camelCase
`replyTo`, and a `Subject` header duplicating a first-class field - every
response was `success: false` with `result: null` and an empty `queued`.
Nothing is partially delivered and then rejected, so a caller that retries a
rejected send cannot double-deliver. Treat `EmailSendError` as "nothing
happened", not as "unknown outcome".

**Rejections do not share one error code.** A schema-level problem - an unknown
or misspelled field - answers `10001 invalid_request_schema`. A well-formed
request carrying a disallowed header answers `10202 email.invalid`. A caller
experiences both as the same class, so branch on `success: false` rather than
on a code; anything keying on the code needs both. `EmailSendError` carries
only the HTTP status today, which is why this has not bitten yet - it will the
moment someone wants to tell "you sent garbage" apart from "that header is not
permitted".

Custom headers are **allowlisted** rather than filtered
([headers reference](https://developers.cloudflare.com/email-service/reference/headers/)):
a disallowed header rejects the whole send instead of being stripped. Verified:
`headers: { "Subject": "..." }` answers `10202 email.sending.error.email.invalid`
and sends nothing, because `From`/`To`/`Cc`/`Bcc`/`Subject`/`Reply-To` duplicate
first-class fields. Any `X-` header is accepted.

The adapter passes `headers` through verbatim and deliberately does not
re-implement the allowlist: duplicating a provider's rule client-side only
drifts from it.

### Use `oneClickUnsubscribeHeaders` for RFC 8058, not hand-built headers

```ts
import { oneClickUnsubscribeHeaders } from "@anbase/email";

await email.send({
  to, subject, html,
  headers: oneClickUnsubscribeHeaders("https://example.com/u/opaque"),
});
```

It emits **both** headers, because one without the other is not partial
compliance - a `List-Unsubscribe` with no `List-Unsubscribe-Post` is just the
older header and one-click never activates - and it throws
`InvalidUnsubscribeUrlError` on anything that is not an absolute HTTPS URL.

That check has to live here because nothing else does it. [RFC 8058
section 3.1](https://www.rfc-editor.org/rfc/rfc8058) is unambiguous - "The
List-Unsubscribe header field MUST contain one HTTPS URI" - while Cloudflare's
headers reference claims non-TLS URIs are rejected and **a live probe proved
otherwise**: `<http://example.com/u>` was accepted and queued. So a
non-compliant header reaches the recipient silently, and Google and Yahoo have
enforced one-click for bulk mail since November 2025.

`mailto:` is refused too. It is valid for the older `List-Unsubscribe` header
but not for one-click, which is what this helper builds.

The port itself still passes `headers` through verbatim and validates nothing -
a port that checked one header and not the others would teach callers it checks
things when it mostly does not.

Treat that page as a starting point, not a source. Three of its statements are
now known to be wrong against the live API: the accepted field list, the
response shape, and this.

## A 200 does not mean delivered - check the body, not `response.ok`

Cloudflare's Email Sending API answers `HTTP 200` with a **per-recipient
outcome in the body** - `result.delivered`, `result.queued`, and
`result.permanent_bounces` are separate arrays. A permanently bounced
recipient comes back listed in `permanent_bounces` alongside a 200 status,
not as a non-`ok` response - `response.ok` is `true` either way. A
common case is Sign in with Apple: Apple drops mail to a private-relay
address unless the sender is registered, so an adapter that checked only
`response.ok` would report every one of those bounces as delivered.

The adapter now checks the body: the recipient's address must appear
case-insensitively in `delivered` or `queued`, or it throws
`EmailRejectedError`. An unreadable body (fails to parse as JSON at all)
still resolves with `messageId: null` - a schema drift should not turn into
an outage - but a *readable* body that omits the recipient from all three
lists throws, same as an explicit bounce.

## `messageId` can be null, and that is not defensiveness

Cloudflare's REST reference documents the response as carrying only
`delivered`/`queued`/`permanent_bounces`, but a real send also returns
`result.message_id`. The field is undocumented, so the type does not promise
it. Delivery-event subscriptions (`message.delivered`/`bounced`/`complained`,
over Queues) key on that id plus the recipient, so a caller persisting it for
correlation has to handle the case where there is nothing to correlate on.

Reading it is best-effort by design: the body is parsed **only** on an `ok`
response, and a malformed body yields `null` rather than failing a send the API
already accepted. A failed response's body is never read at all - it can echo
the bearer token back.

## Timeouts

Every Cloudflare send carries `AbortSignal.timeout(timeoutMs)`, so a slow
provider cannot hang the request that sends (a sign-in, say). The signal
aborts with a `TimeoutError` DOMException
([DOM standard](https://dom.spec.whatwg.org/#dom-abortsignal-timeout)), which
the adapter rethrows as `EmailTimeoutError`. `AbortSignal.timeout` exists on
Bun, Node and Workers, so the adapter runs unchanged on each.

| Option | Type | Default | Effect |
|---|---|---|---|
| `timeoutMs` | positive whole number | `10000` (`CLOUDFLARE_EMAIL_DEFAULTS.timeoutMs`) | milliseconds a send waits for Cloudflare's answer |
| `timeoutMs` on `SendEmailInput` | positive whole number | the adapter's `timeoutMs` | this send only, e.g. a shorter wait inside an interactive request |
| `apiBaseUrl` | URL string | `https://api.cloudflare.com/client/v4` (`CLOUDFLARE_EMAIL_DEFAULTS.apiBaseUrl`) | the API root `/accounts/<accountId>/email/sending/send` is appended to, e.g. a proxy or a test server; the account id is URL-encoded |

```ts
const port = cloudflareEmailAdapter({ ...config, timeoutMs: 5_000 });
try {
  await port.send(message);
} catch (error) {
  if (error instanceof EmailTimeoutError) {
    // Cloudflare may still deliver it: retry with an idempotency key, not blindly.
  }
}
```

A timeout is **not** "nothing happened", unlike `EmailSendError` on a 4xx:
the request may have reached Cloudflare and been queued. Retrying it can
deliver the message twice.

## Workers `send_email` binding

On Cloudflare Workers, a `send_email` binding sends through Email Service
with no API token in the Worker's secrets
([send bindings](https://developers.cloudflare.com/email-service/configuration/send-bindings/),
[Workers API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)).
Use it for a backend deployed as a Worker; use the REST adapter anywhere
else (Bun, Node, a Worker without the binding).

```ts
import { cloudflareBindingEmailAdapter, type SendEmailBinding } from "@anbase/email";

export default {
  async fetch(request: Request, env: { EMAIL: SendEmailBinding }) {
    const email = cloudflareBindingEmailAdapter({
      binding: env.EMAIL,
      fromAddress: "noreply@example.com",
      fromName: "Example",
    });
    await email.send({ to: "user@example.com", subject: "Your code", html: "<p>123456</p>", text: "123456" });
    return new Response("sent");
  },
};
```

What it sends to the binding (the binding's structured builder, not raw
MIME): `from` as `"noreply@example.com"`, or `{ email, name }` when a name
is set (the binding spells the address `email`, the port `address`),
`to`, `subject`, `html`, `text`, `replyTo` (camelCase, unlike REST) and
`headers`. `messageId` is the binding's `messageId`.

`SendEmailBinding` is typed structurally, so `@cloudflare/workers-types`'
`SendEmail` assigns to it and the package needs no Workers types.

The binding exists only inside `fetch(request, env)`, while most code
imports one `email` port at module scope. `@anbase/email/request-scope`
bridges the two (a subpath because it imports `node:async_hooks`, which a
Worker has only with `nodejs_compat`):

```ts
import { cloudflareBindingEmailAdapter, createEmailPort } from "@anbase/email";
import { createRequestScopedEmailPort } from "@anbase/email/request-scope";
import { createLogger } from "@anbase/logger";

const logger = createLogger({ name: "email" });
const scoped = createRequestScopedEmailPort({
  fallback: () => createEmailPort({ provider: "logging" }, logger), // outside any request
});
export const email = scoped.port;

// per request, where env is in reach:
scoped.runWithPort(cloudflareBindingEmailAdapter({ binding: env.EMAIL, fromAddress }), () => handle(request));
```

The CLI's `email` module generates exactly this for a backend Worker (see
the `anbase-cli` skill, "Email").

Gotchas:

- The sender must be on a domain onboarded to Email Service, and a binding
  with `allowed_sender_addresses` refuses any other From address
  (`E_SENDER_NOT_VERIFIED` / not allowed).
- Destinations: Cloudflare's send-bindings page says an unrestricted
  binding "can send to any verified destination address in your account",
  and its overview says sending to verified destination addresses is free
  on every plan while Email Sending to anyone else is a Workers Paid
  feature. If a send to a user fails with `E_RECIPIENT_NOT_ALLOWED`,
  check the account's Email Sending plan before the code.
- `allowed_destination_addresses` and `destination_address` limit
  recipients further, for an alerts-only Worker.
- `wrangler dev` uses a local simulator that stores the message instead
  of sending it, unless the binding sets `remote: true`.
- No timeout applies, `SendEmailInput.timeoutMs` included: the binding's
  `send()` takes no signal (`SendEmail` in `@cloudflare/workers-types`), so
  the Worker's own request limits bound it.

## Idempotency keys

Use `withEmailIdempotency` when a send can be retried after it may already
have gone out: a durable job or queue consumer retrying a step, a webhook
redelivered, a timeout (`EmailTimeoutError`) retried. Without it, the
recipient gets the message once per attempt. Interactive sends a person
repeats on purpose (a new sign-in code) do not need it.

Neither Cloudflare surface takes an idempotency key: the Email Sending REST
reference documents only the `Authorization` header and a body without one
([API reference](https://developers.cloudflare.com/api/resources/email_sending/methods/send/)),
and the Workers binding's builder has no such field. So the key never
reaches the provider; the decorator dedupes on it against a store you pass.

```ts
import {
  cacheEmailIdempotencyStore,
  createEmailPort,
  EmailIdempotencyError,
  withEmailIdempotency,
} from "@anbase/email";
import { redisCache } from "@anbase/cache";

const email = withEmailIdempotency(createEmailPort(config, logger), {
  store: cacheEmailIdempotencyStore(redisCache(redisConfig)),
});

await email.send({
  to,
  subject,
  html,
  text,
  idempotencyKey: `${notificationId}:email`,
});
```

A send without `idempotencyKey` passes straight through. With one:

| The key's earlier send | This send |
|---|---|
| none | sends, and stores the result |
| succeeded | returns that `{ messageId }`, sends nothing |
| still running, claimed less than `pendingTtlMs` ago | throws `EmailIdempotencyError`, `reason: "in-progress"` |
| claimed `pendingTtlMs` or more ago and never settled (the sender crashed) | throws `EmailIdempotencyError`, `reason: "outcome-unknown"` until the key expires |
| failed and proved nothing was sent | sends again (the key was released) |
| failed with an unknown outcome (timeout, 5xx, network error, a binding code outside `EMAIL_BINDING_REFUSED_CODES`) | throws `EmailIdempotencyError`, `reason: "outcome-unknown"` until the key expires |
| used for a different message (another `to`, `subject`, `html`, `text`, `from`, `replyTo` or header) | throws `EmailIdempotencyError`, `reason: "payload-mismatch"` |
| any, key empty or longer than `maxKeyLength` | throws `EmailIdempotencyError`, `reason: "invalid-key"` |

`EmailIdempotencyError` means this call sent nothing. `reason` is one of
`EMAIL_IDEMPOTENCY_FAILURES`.

| Option | Type | Default | Effect |
|---|---|---|---|
| `store` | `EmailIdempotencyStore` | required | where records live |
| `ttlMs` | positive whole number | `86400000` (24 hours) | how long a key is remembered |
| `pendingTtlMs` | positive whole number | `300000` (5 minutes) | how long a claimed key reads `in-progress`; after it, `outcome-unknown` |
| `keyPrefix` | string | `email-idempotency:` | prepended to every key in the store |
| `maxKeyLength` | positive whole number | `256` | longest key accepted |
| `isNotSent` | `(error: unknown) => boolean` | `provesNothingWasSent` | true frees the key for a retry; false keeps it `unknown` |
| `onRecordError` | `(error: unknown, key: string) => void` | `ignoreRecordError` | called when a send succeeded but its record could not be written; the send still resolves with its result, even when this callback throws |
| `now` | `() => number` | `Date.now` | the clock pending leases are measured on |

One send can keep its key for longer or shorter than the decorator's
`ttlMs`, with `idempotencyTtlMs` on `SendEmailInput` (a positive whole
number of milliseconds; ignored without an `idempotencyKey`). The TTL is
not part of the message, so a retry with another `idempotencyTtlMs` still
replays the first send. A bad value throws `InvalidEmailConfigError`
(`withEmailIdempotency: idempotencyTtlMs must be a positive whole number of
milliseconds, not 0`) before anything is sent. While the send runs, the
key is claimed for at least `pendingTtlMs`, so a TTL shorter than the
pending lease cannot let a slow send go out twice; the shorter TTL applies
to the record left once the send settles. (The same holds for a decorator
`ttlMs` below `pendingTtlMs`.)

```ts
// A weekly digest: a retry within the week must not send it twice.
await email.send({
  to,
  ...digest,
  idempotencyKey: `digest:${userId}:${week}`,
  idempotencyTtlMs: 7 * 24 * 60 * 60 * 1000,
});
```

`provesNothingWasSent` counts as "nothing sent": `EmailSendError` below
500 (the API refuses a malformed or rate-limited request before sending,
see above), `EmailRejectedError`, `InvalidEmailConfigError`,
`InvalidEmailMessageError`, and an `EmailBindingSendError` whose code is in
`EMAIL_BINDING_REFUSED_CODES`: the codes Cloudflare's Workers API lists for
a message it refused (`E_VALIDATION_ERROR`, `E_FIELD_MISSING`,
`E_TOO_MANY_RECIPIENTS`, `E_TOO_MANY_ATTACHMENTS`, `E_SENDER_NOT_VERIFIED`,
`E_RECIPIENT_NOT_ALLOWED`, `E_RECIPIENT_SUPPRESSED`,
`E_SENDER_DOMAIN_NOT_AVAILABLE`, `E_CONTENT_TOO_LARGE`,
`E_RATE_LIMIT_EXCEEDED`, `E_DAILY_LIMIT_EXCEEDED` and the `E_HEADER*`
codes; [error codes](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)).
`E_DELIVERY_FAILED`, `E_INTERNAL_SERVER_ERROR`, a code not in that list and
an error with no code leave the outcome unknown. Pass your own `isNotSent`
to prefer a possible duplicate over a possibly lost message.

When the store fails while a failed send is being settled, the send
rejects with an `AggregateError` whose `errors` are `[providerError,
storeError]`, so the provider's error is never hidden
([ECMA-262 AggregateError](https://tc39.es/ecma262/#sec-aggregate-error-objects)).
A check such as `error instanceof EmailSendError` is false for that
wrapper: unwrap it first with `emailSendCause(error)`, which returns
`errors[0]` for an `AggregateError` and the error itself otherwise.

```ts
import { EmailSendError, emailSendCause } from "@anbase/email";

try {
  await email.send(message);
} catch (error) {
  const cause = emailSendCause(error);
  if (cause instanceof EmailSendError && cause.status === 429) {
    // back off and retry later
  }
}
```

An `isNotSent` that throws is not a store failure: its own error rejects
the send, and the key stays pending.

Stores (`EmailIdempotencyStore`: `claim`, `put`, `release`):

| Store | Shared across processes | `claim` atomic | Use for |
|---|---|---|---|
| `memoryEmailIdempotencyStore({ maxEntries? })` (default 10000, oldest dropped first) | no | yes, in one process | tests, one long-lived server |
| `cacheEmailIdempotencyStore(cache)` | yes | no: read, then write | sequential retries through any `{ get, set, delete }` cache, e.g. `@anbase/cache`'s `CachePort` |
| your own | yes | yes | concurrent senders: implement `claim` as one atomic write, e.g. Redis `SET key value NX PX ttl` or `INSERT ... ON CONFLICT DO NOTHING RETURNING` |

Prior art: the key format, the 256-character limit, the 24-hour window and
the conflict and payload-mismatch refusals follow Resend's
`Idempotency-Key` ([Resend docs](https://resend.com/docs/dashboard/emails/idempotency-keys))
and the IETF draft `Idempotency-Key` header
(draft-ietf-httpapi-idempotency-key-header-07), which also returns the
first request's result on a repeat and answers a request that overlaps a
running one with a conflict. Neither bounds how long a request may stay
running; `pendingTtlMs` does, so a sender that died mid-send does not
leave its key `in-progress` for the whole `ttlMs`. Stripe
([idempotent requests](https://docs.stripe.com/api/idempotent_requests))
likewise saves nothing for a request that never began executing, which is
why a proven refusal releases the key here.

Gotchas:

- Key one message, not one job: `${notificationId}:${channel}` stays the
  same across a job's retries; a random id per attempt dedupes nothing.
- A Worker's in-memory store lives in one isolate; use a shared store there.
- A send that succeeded but whose record could not be written resolves
  with its result and calls `onRecordError`; the key then reads
  `in-progress` for `pendingTtlMs` and `outcome-unknown` after, until
  `ttlMs`: nothing is sent twice.
- A failed send that proved nothing went out releases its key; if that
  release fails (the `AggregateError` above), the key stays pending: it
  reads `in-progress`, then `outcome-unknown` after `pendingTtlMs`, and
  frees only when `ttlMs` expires. Retry such a message with a new key, or
  delete the key in the store.

## Templates

Use `renderEmail` (one message) or `defineEmailTemplate` (a reusable
message kind) instead of hand-written HTML strings. A message is a list of
blocks; every string in it is escaped, both the html and the plain-text
part come from the same blocks, and the layout carries `lang`/`dir`, a
dark-mode stylesheet and no images. The result maps onto `send` as it is.

```ts
import { defineEmailTemplate, type EmailContent } from "@anbase/email";

export const signInEmail = defineEmailTemplate(
  (props: { code: string; link: string; minutes: number }, locale): EmailContent => ({
    subject: "Sign in to Example",
    preheader: `Your code is ${props.code}`,
    blocks: [
      { kind: "heading", text: "Sign in to Example" },
      { kind: "paragraph", text: "Enter this code, or use the button." },
      { kind: "code", code: props.code, label: "Your code" },
      { kind: "button", href: props.link, label: "Sign in" },
      { kind: "note", text: `It expires in ${props.minutes} minutes.` },
    ],
    footer: "You got this because someone asked to sign in as you.",
  }),
);

const rendered = await signInEmail.render(
  { code: "482913", link: "https://example.com/auth/sign-in-link?token=...", minutes: 10 },
  { locale: { lang: "en", dir: "ltr" } },
);
await email.send({ to, ...rendered });
```

The text part of that message, as rendered in the package's tests:

```text
Sign in to Example

Enter this code, or use the button.

Your code
482913

Sign in: https://example.com/auth/sign-in-link?token=...

It expires in 10 minutes.

You got this because someone asked to sign in as you.
```

Blocks (`EMAIL_BLOCK_KINDS`):

| `kind` | Fields | html | text part |
|---|---|---|---|
| `heading` | `text` | `<h1>` | the text |
| `paragraph` | `text` | `<p>` | the text |
| `code` | `code`, `label?` | the label as a note, then a large monospace box, `dir="ltr"` even in an RTL message | the label, then the code on its own line |
| `button` | `href`, `label` | a table-cell button (the cell carries the color, which Outlook paints) | `<label>: <href>` |
| `note` | `text` | small muted `<p>` | the text |
| `divider` | - | `<hr>` | `---` |
| `html` | `html`, `text` | `html` **as it is, not escaped** | `text` |

`EmailContent` is `{ subject, preheader?, blocks, footer? }`. The
preheader is the inbox preview line: hidden in the message, cut to 200
code points (never inside a surrogate pair) and padded with invisible
characters up to 200 so the client does not fill the preview with body
text, and left out of the text part.

Options (`RenderEmailOptions`), for `renderEmail(content, options)`,
`defineEmailTemplate(build, defaults)` and `template.render(props,
options)`. Options passed to `render` win over the template's defaults; a
`theme` is merged field by field and color by color:

| Option | Type | Default | Effect |
|---|---|---|---|
| `locale` | `EmailLocale`: `{ lang: string; dir: EmailDirection }`, `dir` one of `EMAIL_DIRECTIONS` (`ltr`, `rtl`) | `DEFAULT_EMAIL_LOCALE`, `{ lang: "en", dir: "ltr" }` | `lang` and `dir` on `<html>` and on the message article (some clients drop `<html>`), and left or right alignment |
| `theme` | `EmailThemeOverrides` | `DEFAULT_EMAIL_THEME` | each field and each color replaces only itself |
| `linkProtocols` | `string[]` | `["https:", "http:"]` (`EMAIL_RENDER_DEFAULTS`) | the schemes a button may link to; pass `["https:"]` in production. Entries are lowercased and given their `:` (`"HTTPS"` is `https:`); one that is not a scheme throws `InvalidEmailConfigError` |
| `colorSchemes` | `EmailColorScheme[]`, from `EMAIL_COLOR_SCHEMES` (`light`, `dark`) | `["light", "dark"]` | the schemes the message declares in its `color-scheme` and `supported-color-schemes` metas and `:root` rule. `["light"]` declares light only and leaves out the dark stylesheet, for a brand that must look the same in every client. `[]` declares no scheme: no `color-scheme` or `supported-color-schemes` meta, no `<style>` block, only the inline light styles, so each client renders it as its own settings say. A non-empty list must include `light` (the inline styles carry the light palette); written once each, light first. Anything else throws `InvalidEmailConfigError` (`colorSchemes must be empty, or include light and only light, dark`) |
| `text` | `EmailTextOptions`: `{ link?, code?, divider?, separator? }`, each a string | `{ link: "{label}: {href}", code: "{label}\n{code}", divider: "---", separator: "\n\n" }` (`EMAIL_RENDER_DEFAULTS.text`) | the plain-text part's wording: `link` for a button (`EMAIL_TEXT_LINK_PLACEHOLDERS`), `code` for a code block with a label (`EMAIL_TEXT_CODE_PLACEHOLDERS`; a code without a label is the code alone), `divider` for a divider block, `separator` between blocks. Placeholders are replaced once, so a value holding `{href}` stays as it is. Only `{href}` (in `link`) and `{code}` (in `code`) are required, or the text part would lose them: `InvalidEmailConfigError`; `{label}` may be left out. Merged field by field, like `theme`; a field passed as `undefined` keeps the template's value |

`DEFAULT_EMAIL_THEME` is `@anbase/ui`'s default theme in hex (mail clients
read neither `oklch` nor CSS variables); a test converts `tokens.css` and
fails when they drift. The dark `surface` (`#171717`) has no token: it
raises the card off the page. Every value is checked against its kind:

| Kind | Fields | Accepted |
|---|---|---|
| color | every `colors` and `darkColors` entry | `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or `rgb()`/`rgba()` with numbers |
| length | `contentWidth`, the sizes, `codeLetterSpacing`, `blockGap`, `borderWidth` | `0` or a number with `px`, `em`, `rem`, `%` or `pt` |
| lengths | `radius`, `cardPadding`, `buttonPadding`, `pagePadding` | one to four lengths separated by spaces |
| line height | the three line heights | a unitless number or a length |
| weight | `fontWeightStrong` | `normal`, `bold` or `100` to `900` |
| font family | `fontFamily`, `monoFontFamily` | comma-separated names of letters, digits, spaces and dashes, optionally in single quotes |

Anything else throws `InvalidEmailConfigError`, since theme values are
written into styles: colors accept only hex and `rgb()`/`rgba()`, so
`transparent`, named colors (`red`) and `hsl()` are refused, as are
`url(...)`, `expression(...)` and entities such as `&#59`.


| Field | Default |
|---|---|
| `fontFamily` | system sans-serif stack |
| `monoFontFamily` | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` |
| `radius`, `contentWidth` | `4px`, `560px` |
| `fontSize`, `headingSize`, `codeSize`, `noteSize` | `16px`, `20px`, `28px`, `13px` |
| `codeLetterSpacing` | `4px` |
| `lineHeight` (paragraphs, notes, footer), `headingLineHeight`, `buttonLineHeight` | `1.5`, `1.3`, `1.2` |
| `fontWeightStrong` (heading, code, button label), `borderWidth` (card border, divider) | `600`, `1px` |
| `blockGap` (below each block, inside the code box, above the footer), `cardPadding`, `buttonPadding`, `pagePadding` | `16px`, `32px 24px`, `12px 24px`, `24px 12px` |
| `colors` | `background #f5f5f5`, `surface #ffffff`, `text #0a0a0a`, `mutedText #555555`, `border #e5e5e5`, `accent #87c334`, `accentText #0a0a0a`, `codeBackground #f5f5f5` |
| `darkColors` | `background #0a0a0a`, `surface #171717`, `text #fafafa`, `mutedText #b7b7b7`, `border #262626`, `accent #87c334`, `accentText #0a0a0a`, `codeBackground #262626` |

```ts
renderEmail(content, {
  locale: { lang: "ar", dir: "rtl" },
  theme: { radius: "8px", colors: { accent: "#1d4ed8", accentText: "#ffffff" } },
  linkProtocols: ["https:"],
});

// Light only, and an Arabic text part: the link on its own line, no divider dashes.
renderEmail(content, {
  colorSchemes: ["light"],
  text: { link: "{label}\n{href}", divider: "* * *", code: "{label}: {code}" },
});
// html: <meta name="color-scheme" content="light">, no prefers-color-scheme block
// text: "Hello\n\n* * *\n\nStart\nhttps://example.com/start\n"
```

Dark mode is a `@media (prefers-color-scheme: dark)` block with
`color-scheme`/`supported-color-schemes` metas; clients that ignore it show the light
colors, so keep both palettes readable. `colorSchemes: ["light"]` only
declares light: a client that applies its own dark mode whatever the
message declares can still change its colors. Which one to pick:

| `colorSchemes` | Metas and stylesheet | Use when |
|---|---|---|
| `["light", "dark"]` (default) | both declared, dark `@media` block | the message should follow the reader's dark mode with your own dark palette |
| `["light"]` | `light` declared, no dark block | the brand must stay light; clients that honour the declaration (Apple Mail) keep it light |
| `[]` | nothing: no metas, no `<style>` | you want no declaration at all, the client deciding as for a plain message; Litmus lists Apple Mail as rendering a message without the dark-mode metas the same in light and dark mode (litmus.com/blog/the-ultimate-guide-to-dark-mode-for-email-marketers) |

`EmailTemplate<Props>` (`render(props, options?) => Promise<RenderedEmail>`)
is the port (an engine ignores options it has no use for, such as `theme`): a template rendered by another engine, such as React Email's
`render()` and `render(el, { plainText: true })`, implements the same
interface and callers do not change.

Refusals, all thrown before anything is sent:

- `InvalidEmailLinkError` - a button `href` that is not an absolute URL on
  an allowed scheme (`javascript:`, `data:`, a relative path). An allowed
  link is written, in both the html and the text part, as the URL parser
  serialises it (`HTTPS://Example.COM/a b` becomes
  `https://example.com/a%20b`); the parser drops tabs and newlines, so a
  link with an embedded newline cannot show a second URL on its own line
  in the text part.
- `InvalidEmailConfigError` - a `dir` outside `EMAIL_DIRECTIONS`, a theme
  value outside its kind (above), or a `linkProtocols` entry that is not a
  scheme.

Gotchas:

- Links in a message must be the published URL a person may see, never an
  internal `/api` mount; build them with `@anbase/sent-links`.
- `escapeHtml` is exported for text you put into an `html` block yourself;
  the `html` block is the only unescaped path.
- Prior art: the preheader padding follows React Email's `Preview`, the
  head metas and the `role="article"` wrapper with `lang`/`dir` follow
  Maizzle's `Layout` (both MIT, read, not copied). Neither is a
  dependency: React Email would put React in the API Worker and MJML
  writes no text part.

## Sign-in message template

`signInEmailTemplate(options)` is a ready-made `EmailTemplate` for
passwordless sign-in: a code to type, a sign-in button, or both in one
message, with the expiry and a line for a recipient who did not ask. Use it
instead of writing the blocks yourself; the `auth` module's
`emailDelivery=combined` answer generates a call to it (see the
`anbase-auth` skill).

```ts
import { SIGN_IN_EMAIL_MESSAGES_AR, signInEmailTemplate } from "@anbase/email";

const signIn = signInEmailTemplate({ appName: "Example" });
const message = await signIn.render({
  code: "482913",
  link: "https://example.com/auth/sign-in-link?token=...",
  expiresInSeconds: 600,
});
await email.send({ to, ...message });

const arabic = signInEmailTemplate({
  appName: "مثال",
  messages: SIGN_IN_EMAIL_MESSAGES_AR,
  locale: { lang: "ar", dir: "rtl" },
});
```

| Option | Type | Default | Effect |
|---|---|---|---|
| `appName` | string | required | the `{app}` in the copy |
| `messages` | `Partial<SignInEmailMessages>` | `SIGN_IN_EMAIL_MESSAGES_EN` | copy, key by key; the placeholders in `SIGN_IN_EMAIL_PLACEHOLDERS` (`{app}`, `{code}`, `{minutes}`) are replaced (values are never scanned again) |
| `codeInSubject` | boolean | `false` | `subjectWithCode` (`{code} is your {app} sign-in code`) instead of `subject`, when the message has a code |
| `locale`, `theme`, `linkProtocols`, `colorSchemes`, `text` | `RenderEmailOptions` | as `renderEmail` | passed through |

Render props: `code?`, `link?`, `expiresInSeconds` (a positive whole
number; the message says it in whole minutes, rounded up). Neither `code`
nor `link` throws `InvalidEmailMessageError`; a link on a disallowed scheme
throws `InvalidEmailLinkError`. `SignInEmailMessages` keys: `subject`,
`subjectWithCode`, `preheader`, `heading`, `codeLabel`,
`linkIntroWithCode`, `linkIntro`, `button`, `expiry`, `notRequested`.

## Extension points

Change what a send does without forking the package or editing generated
code. Reach for the lowest rung that works (the contract every package
follows is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another provider (a dev log, an SMTP relay) | adapter | any object with `send(input)` is an `EmailPort` |
| Refuse, rewrite or observe a send (suppression list, staging redirect, metrics) | hook | `beforeSend`, `afterSend`, `onError` |
| Replace or wrap the send itself (route one domain elsewhere) | override | `send`, which gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendEmailPort(port, extensions, context?)` adds them around any
`EmailPort`, a project's own adapter included; `createEmailPort(config,
logger, extensions?)` does the same for a built-in adapter and passes its
provider as context. With no `extensions`, or ones that add nothing,
`createEmailPort` and `extendEmailPort` return the adapter itself: the send
runs exactly as before.

```ts
import { createEmailPort, type EmailPlugin } from "@anbase/email";

class EmailSuppressedError extends Error {
  readonly code = "EMAIL_SUPPRESSED";
}

const suppression: EmailPlugin = {
  id: "suppression-list",
  hooks: {
    beforeSend: (input) => {
      if (blocked.has(input.to)) throw new EmailSuppressedError(input.to);
    },
  },
};

const email = createEmailPort({ provider: "logging" }, logger, {
  plugins: [suppression],
  hooks: { afterSend: (result, event) => metrics.sent(event.provider, result.messageId) },
  overrides: {
    send: (input, next) =>
      input.to.endsWith("@example.test") ? next({ ...input, to: "sink@example.com" }) : next(input),
  },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeSend` | hook | `(input: SendEmailInput, context: EmailHookContext) => SendEmailInput \| void` | none | runs before the send; return a replacement message, nothing to keep it, or throw a coded error to refuse |
| `afterSend` | hook | `(result: SendEmailResult, event: EmailHookContext & { input }) => void` | none | runs after a successful send; observes only, its return is ignored |
| `onError` | hook | `(error, event: EmailHookContext & { op: "send", phase: "before" \| "operation", input }) => void` | none | sees every failed send, a refusing `beforeSend` included (`phase: "before"`); the original error is rethrown after it |
| `send` | override | `(input, next) => SendEmailResult` | the adapter's `send` | replaces the send; `next(input)` runs the adapter (or the override before this one) |

Every hook takes one function or an array, and every `afterSend` and
`onError` hook runs even when an earlier one throws. `EmailHookContext` is
`{ provider: string | null }`: the provider that picked the adapter, a
built-in one (`logging`, ...) or a project adapter's name (`development-log`),
or `null` for a port passed to `extendEmailPort` without one. Exported for listing them: `EMAIL_HOOK_POINTS`,
`EMAIL_OVERRIDE_POINTS`, `EMAIL_OPERATIONS` and `EMAIL_EXTENSION_POINTS`
(every rung, read by agents and `anbase eject`).

Plugins (`EmailPlugin`: `id`, optional `requires`, `hooks`, `overrides`) run
in list order before the caller's own hooks; overrides wrap the other way,
so the caller's own `send` override is outermost. Errors carry a stable
`code` (`@anbase/extend`'s `isExtensionFailure`):

| Code | When |
|---|---|
| `HOOK_FAILED` | an `afterSend` or `onError` hook threw (after every hook ran). From `afterSend`, `operationCompleted` is `true` and `result` holds the send's result (`messageId`): the mail went out, so do not retry the send |
| `PLUGIN_DUPLICATE`, `PLUGIN_REQUIRES`, `INVALID_PLUGIN_ID` | the plugin list is wrong; thrown by `extendEmailPort`/`createEmailPort`, at startup |
| `UNKNOWN_EXTENSION_POINT` | a key this package does not take: a hook or override name (`beforeSent`), a top-level key other than `hooks`, `overrides`, `plugins` and `adapters` (`hook`), or a plugin key other than `id`, `requires`, `hooks`, `overrides` |

A project's own adapters, picked by `EMAIL_PROVIDER` next to the built-in
providers, go through `projectEmailAdapter(adapters, provider)`: it returns
the factory `provider` names (own keys only), `undefined` for any other
value, and throws `EmailAdapterNameError` (an `InvalidEmailConfigError`
with `code: "EMAIL_ADAPTER_NAME_TAKEN"` and the clashing `names`) when an
adapter reuses a built-in name (`logging`, `cloudflare`,
`cloudflare-binding`). `EmailProjectExtension`
is `EmailExtensions` plus `adapters: Record<string, (logger) => EmailPort>`.

In a project generated with the `email` module, all of this lives in the
seeded `apps/backend/src/lib/email-app.ts` (`email.extensionFile`, see the
`anbase-cli` skill's "Email"), which `email.ts` reads: a development-only
log adapter is one line in it, not an edit of `email.ts`:

```ts
// apps/backend/src/lib/email-app.ts (the project's file)
import type { EmailProjectExtension } from "@anbase/email";
import { devLogEmailAdapter } from "./dev-email";

export const appEmail: EmailProjectExtension = {
  hooks: {},
  overrides: {},
  plugins: [],
  adapters: { "development-log": devLogEmailAdapter },
};
```

Adopting it in an existing project: `bun update @anbase/email`.
`@anbase/extend` comes with it as a peer dependency (Bun and npm install
peers by default; with `--omit=peer`, add it yourself). Nothing changes until
something passes `extensions`.

Gotchas:

- The adapter still checks the message a `beforeSend` returns: a subject or
  sender name with a line break is refused (`InvalidEmailMessageError`)
  whichever hook added it.
- Put hooks inside `withEmailIdempotency`, not around it:
  `withEmailIdempotency(extendEmailPort(adapter, extensions), options)`, so a
  deduplicated retry does not run them again.
- Keys are checked when the port is built: `beforeSent` or a misspelled
  `hook` fails with `UNKNOWN_EXTENSION_POINT` at startup, not silently on
  every send. Only the object's own keys are read, so nothing inherited
  (a polluted `Object.prototype`) becomes a hook.
- `onRecordError` (on `withEmailIdempotency`) predates this contract and
  stays as it is.

## Usage

From the package's own `README.md`:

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

Send a text part whenever you send html - a missing `multipart/alternative`
text part reads badly in plain-text clients and drags deliverability.

Per-send overrides, for a multi-tenant caller that would otherwise build a
fresh port per message just to vary a display name:

```ts
await email.send({
  to: "user@example.com",
  subject: "Your code",
  html: "<p>123456</p>",
  from: { address: "team@tenant.example", name: "Tenant" },
  replyTo: "support@tenant.example",
  headers: {
    "List-Unsubscribe": "<https://tenant.example/u/abc>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
});
```

Dev-mode fallback - pass `{ provider: "logging" }` instead; the choice is
data the caller resolves once, not read from the environment inside this
package:

```ts
const email = createEmailPort({ provider: "logging" }, logger);
await email.send({ to: "user@example.com", subject: "Your code", html: "<p>123456</p>" });
// logs { to, subject } only - never the html body, the text part, the
// reply-to or custom headers - never sends, and returns { messageId: null }
```

Direct adapter use and the exact wire body it posts, from `tests/cloudflare.test.ts`:

```ts
import { cloudflareEmailAdapter } from "@anbase/email";

const port = cloudflareEmailAdapter({
  accountId: "acct-1",
  apiToken: "secret-token",
  fromAddress: "noreply@example.com",
  fromName: "Example",
});

await port.send({
  to: "user@example.com",
  subject: "Your code",
  html: "<p>123456</p>",
  replyTo: "support@example.com",
});

// POSTs to https://api.cloudflare.com/client/v4/accounts/acct-1/email/sending/send
// with Authorization: Bearer secret-token, and body:
// {
//   "from": { "address": "noreply@example.com", "name": "Example" },
//   "to": "user@example.com",
//   "subject": "Your code",
//   "html": "<p>123456</p>",
//   "reply_to": "support@example.com"
// }
```

Note `replyTo` going out as `reply_to`. An optional the caller omits is absent
from the body entirely, not sent as `null`.

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Sending `from` as a plain string (`from: fromAddress`) | Cloudflare Email Service's REST API requires `from` as `{ address, name? }` | Use `cloudflareEmailAdapter`, which already builds `{ address: config.fromAddress, name: config.fromName }` |
| Logging or surfacing `response.text()`/`response.json()` on a failed Cloudflare send | Cloudflare's error response can echo the rejected request - including the bearer token - back in the body | Catch `EmailSendError` and use only `error.message`/the HTTP status it carries; never read the raw response body on failure |
| Assuming the `logging` adapter is a real send in any environment | It always resolves without calling `fetch` - it's a dev/test fallback only, and never logs the `html` body | Use `provider: "cloudflare"` (or a future real adapter) for any environment where delivery must actually happen |
| Reading `process.env` inside code that picks the provider, instead of resolving `EmailConfig` once at the composition root | Breaks the "config passed in explicitly" hexagonal rule and makes the choice untestable | Resolve `EmailProvider`/`EmailConfig` once where the app wires its dependencies, then pass the resolved `EmailConfig` into `createEmailPort` |
| Onboarding a domain onto Cloudflare Email Service by hand before first send | Cloudflare requires the sending domain to be onboarded before `send` will work | See the `cloudflare-email-sending-setup` skill for onboarding a domain; this package only sends once that's done |
| Writing `replyTo` into a hand-built Cloudflare REST body | REST wants `reply_to`; `replyTo` is the Workers binding's spelling. The API ignores unknown fields silently, so it looks like it worked | Use the port's camelCase `replyTo` and let the adapter translate |
| Treating `messageId` as always present, or building a port that returns `void` | Cloudflare returns a `message_id` its own docs omit, so it is real but not promised. Delivery events key on it | Handle `messageId: null`; persist it when present so `message.delivered`/`bounced` can be correlated back |
| Building a fresh `EmailPort` per message to vary the sender name | The adapter's `fromAddress`/`fromName` are only the default | Pass `from: { address, name }` on the individual `send` |
| Passing `""` for a Cloudflare credential and expecting the first send to report it | The adapter refuses empty `accountId`/`apiToken`/`fromAddress` when it is built | Resolve the config at startup; with the CLI's email module, `EMAIL_PROVIDER=cloudflare` requires them in the environment |
| Retrying every `EmailTimeoutError` as if nothing was sent | A timeout means the outcome is unknown; the message may already be queued | Treat it as possibly sent, or retry with an idempotency key |
| Building html with template literals (`<a href="${url}">`) | An unescaped value breaks the markup or injects it, and the text part is forgotten | `renderEmail` / `defineEmailTemplate`: every value escaped, links checked, text part from the same blocks |
| Retrying a job's send with a fresh idempotency key per attempt | A key that changes on every attempt dedupes nothing | Key the message (`${notificationId}:email`), and wrap the port in `withEmailIdempotency` |
| Treating a resolved `send()` (no thrown error) as proof of delivery | `response.ok` is `true` for a permanently bounced recipient too - Cloudflare reports outcome in the body, not the status | Catch `EmailRejectedError` alongside `EmailSendError`; only a resolved `send()` with no thrown error means the recipient was in `delivered`/`queued` |

## Don't hand-roll this

Skip writing your own `fetch()` call against Cloudflare Email Service's REST
endpoint (easy to get the `from`-as-object shape wrong, as already happened
once), your own dev-mode "just log it" fallback, your own dedupe table for
retried sends and your own HTML string templates - all already exist behind one `EmailPort` interface, selected by data
(`createEmailPort`) rather than environment checks scattered through the
codebase.
