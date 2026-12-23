---
name: anbase-extend
description: Use when a project needs an @anbase/* package to behave differently - run something before or after a send or a write, refuse a call, wrap one internal step, swap a store, bundle such changes as a plugin - before filing a request or ejecting the package; when asking "does @anbase/x have a hook for this", "how do I add a beforeSend / beforeAppend", "how do plugins work in anbase", "what does HOOK_FAILED / PLUGIN_REQUIRES / UNKNOWN_EXTENSION_POINT mean"; or when building a package inside anbase that must expose the same extension points. @anbase/extend is the shared contract (typed hooks, overrides with next, plugins, coded errors, a declaration every package exports, and a test kit), and should be used through each package's own extendXPort, never by hand-rolling wrappers around a port or copying a package's internals.
---

# @anbase/extend

One extension contract every `@anbase/*` package follows, so a project
changes a package's behaviour through a typed seam instead of waiting for a
release or ejecting. A project climbs the lowest rung that works:

| # | Rung | Shape | Example |
|---|---|---|---|
| 1 | Options | the package's config, merged over its `DEFAULT_*` table | `createAuditPort({ ..., metadataMaxBytes: 8192 })` |
| 2 | Adapters | any object implementing the package's port | a project's own `EmailPort` |
| 3 | Hooks | `before<Op>`, `after<Op>`, `onError` around each port operation | `beforeSend`, `beforeAppend` |
| 4 | Overrides | one named step replaced, with the default passed as `next` | email's `send`, audit's `redact` |
| 5 | Plugins | a bundle of hooks and overrides with an `id` | a suppression-list plugin |
| 6 | Eject | the package's source in the project (`anbase-eject`) | anything the rungs cannot do |

See the `anbase` skill for how to install it and how to propose changes.
A project rarely imports `@anbase/extend` itself: each package re-exports
what its callers need (`extendEmailPort`, `EmailPlugin`, ...). It is a peer
dependency of every package that adopts the contract, so Bun and npm install
it alongside.

## Which packages have it

| Package | Entry | Hooks | Overrides | Plugins | Skill section |
|---|---|---|---|---|---|
| `@anbase/analytics` | `extendAnalyticsPort`, `createAnalyticsPort(provider, config, extensions)` | `beforeCapture`, `afterCapture`, `beforeFlush`, `afterFlush`, `onError` | `capture`, `flush` | yes | `anbase-analytics`, "Extension points" |
| `@anbase/audit` | `extendAuditPort`, `createAuditPort(config, extensions)` | `beforeAppend`, `afterAppend`, `beforeList`, `afterList`, `onError` | `redact` | yes | `anbase-audit`, "Extension points" |
| `@anbase/cache` | `extendCachePort` | `beforeGet`, `afterGet`, `beforeSet`, `afterSet`, `beforeHas`, `afterHas`, `beforeDelete`, `afterDelete`, `beforeGetOrSet`, `afterGetOrSet`, `onError` | `set`, `has`, `delete` | yes | `anbase-cache`, "Extension points" |
| `@anbase/durable` | `extendDurableExecutor` | `beforeRun`, `afterRun`, `beforeDispatch`, `afterDispatch`, `beforeSendEvent`, `afterSendEvent`, `onError` | `run`, `dispatch`, `sendEvent` | yes | `anbase-durable`, "Extension points" |
| `@anbase/email` | `extendEmailPort`, `createEmailPort(config, logger, extensions)` | `beforeSend`, `afterSend`, `onError` | `send` | yes | `anbase-email`, "Extension points" |
| `@anbase/rate-limit` | `extendRateLimiterPort` | `beforeAdmit`, `afterAdmit`, `beforeReset`, `afterReset`, `onError` | `admit`, `reset` | yes | `anbase-rate-limit`, "Extension points" |
| `@anbase/reverse-proxy` | `extendReverseProxyPort` | `beforeForward`, `afterForward`, `onError` | `forward` | yes | `anbase-reverse-proxy`, "Extension points" |
| `@anbase/storage` | `extendObjectStore` | `beforeFetch`, `afterFetch`, `beforePut`, `afterPut`, `beforeRemove`, `afterRemove`, `beforePresignGet`, `afterPresignGet`, `onError` | `fetch`, `put`, `remove`, `presignGet` | yes | `anbase-storage`, "Extension points" |
| `@anbase/tool-provider` | `extendToolProvider`, `createToolProviderPort(config, extensions)` | `beforeExecute`, `afterExecute`, `beforeStartConnection`, `afterStartConnection`, `onError` | `execute`, `startConnection` | yes | `anbase-tool-provider`, "Extension points" |

Every adopting package exports `<PKG>_EXTENSION_POINTS` (for example
`EMAIL_EXTENSION_POINTS`): its defaults tables, ports and registries, hook
points, override points, plugin entry and the older callback options it keeps
(`legacy`). Read it at runtime to see what a package offers:

```ts
import { EMAIL_EXTENSION_POINTS } from "@anbase/email";

EMAIL_EXTENSION_POINTS.hooks; // { operations: ["send"], points: ["beforeSend", "afterSend", "onError"], entry: "extendEmailPort" }
```

## How a call runs

1. `before` hooks, plugins first (in list order), then the caller's own.
   Each may return a replacement input (every later hook and the operation
   see it), return nothing to keep it, or throw to refuse the call.
2. The override chain: the caller's override is outermost, each plugin's
   inside it in reverse list order, the package's own step innermost. Each
   receives `next`.
3. `after` hooks, same order as `before`. They observe; a return value is
   ignored, so a result never changes behind the caller's back (change one
   with an override). Every one runs even when an earlier one throws.
4. On a failure in 1 or 2, every `onError` hook runs with `phase` `before`
   or `operation`, then the original error is rethrown unchanged.

`after` and `onError` hooks may be shown a safer view of the input than the
operation got: `@anbase/audit` shows them the event redacted, never its
secrets. When building that view throws during a failure, `onError` hooks
still run, shown no input.

Only keys the package takes are accepted, all checked when the port is
built: top-level `hooks`, `overrides`, `plugins` (plus any the package
documents, such as email's `adapters`), plugin keys `id`, `requires`,
`hooks`, `overrides`, and the package's point names. A misspelling (`hook`,
`beforeSent`) is refused with `UNKNOWN_EXTENSION_POINT`. Only an object's own
keys are read, so a polluted `Object.prototype` never becomes a hook.

Every hook point takes one function or an array, sync or async; each is
awaited in turn. The package validates the final input after the `before`
hooks, so a hook cannot bypass a check the package makes.

## Errors

Each is an `ExtensionError` with a stable `code`, a `point` and a `hint`.
Test with `isExtensionFailure(error)`: it checks the code, a string
`point` and a boolean `operationCompleted` rather than the class, so it also
recognises an error from another installed copy of the package and never an
unrelated error that happens to carry `code: "HOOK_FAILED"`.

| Code | When | What to do |
|---|---|---|
| `HOOK_FAILED` | an `after` or `onError` hook threw (after every hook ran; `cause` is the first failure). `operationCompleted: true` and `result` holding the operation's result when it was an `after` hook; `original` holds the operation's error when it was `onError` | fix the hook; never retry a call whose `operationCompleted` is true, read `result` instead |
| `PLUGIN_DUPLICATE` | two plugins share an `id` | pass each plugin once |
| `PLUGIN_REQUIRES` | a plugin's `requires` id is missing or later in the list | add the required plugin earlier in `plugins` |
| `INVALID_PLUGIN_ID` | an `id` outside lowercase letters, digits and `-` (optionally `@scope/` first) | rename the plugin |
| `UNKNOWN_EXTENSION_POINT` | a key the package does not take: a point name (`beforeSent`), a top-level key (`hook`) or a plugin key | use a name the message lists |

The last four are thrown when the extended port is built, so a mistake
fails at startup rather than on the first call.

## Writing a plugin

```ts
import type { EmailPlugin } from "@anbase/email";

export const suppression = (blocked: ReadonlySet<string>): EmailPlugin => ({
  id: "@acme/email-suppression",
  hooks: {
    beforeSend: (input) => {
      if (blocked.has(input.to)) throw new EmailSuppressedError(input.to);
    },
  },
});
```

| Field | Type | Effect |
|---|---|---|
| `id` | string | unique within one `plugins` list |
| `requires` | `string[]` | plugin ids that must come earlier in the list |
| `hooks` | the package's hooks | as the caller's own, run before them |
| `overrides` | the package's overrides | wrapped inside the caller's own |

## Inside anbase: adopting the contract in a package

A package declares its signatures, derives the point lists from them, and
exports one declaration. `hookPoints<S>()([...])` fails to type-check when
the list leaves out a key of `S`, names one `S` lacks, or `S` has a key that
is not `before<Op>`, `after<Op>` or `onError`.

```ts
import {
  type BeforeHook, defineExtensionPoints, hookPoints, overridePoints, type Override,
} from "@anbase/extend";

export interface DemoHookSignatures {
  beforeSend: BeforeHook<Message, DemoContext>;
  afterSend: AfterHook<Message, Sent, DemoContext>;
  onError: ErrorHook<"send", DemoContext>;
}
export const DEMO_HOOK_POINTS = hookPoints<DemoHookSignatures>()(["beforeSend", "afterSend", "onError"]);
```

Then `composeExtensions(extensions, { hooks, overrides })` validates and
orders everything once (`extraKeys` names any top-level key the entry reads
itself), `isUnextended(operation)` lets the entry return the port unwrapped
when nothing is added, and `runExtended(operation, input, context, impl)`
runs one call; an operation's `present(input)` is what its `after` and
`onError` hooks are shown. `@anbase/email`'s `extendEmailPort` is the
reference shape for a one-operation port, `@anbase/audit`'s `extendAuditPort`
for several operations.

Every adopting package also has `tests/extension-contract.test.ts` running
`extensionContractCases(subject)` from `@anbase/extend/testing` (the default
path is unchanged, `before` replaces and refuses, `after` sees the result and
fails with `operationCompleted`, `onError` sees both phases, plugin order,
override `next`), and a `## Extension points` section in its skill naming
every point. In the anbase repository, `bun run check:extensions` enforces
all of this for the packages it lists as enforced (a list that only grows)
and reports the rest as pending.

| Export | Use |
|---|---|
| `BeforeHook`, `AfterHook`, `ErrorHook`, `Override` | the signatures of each point |
| `HooksOf`, `OverridesOf`, `Extensions`, `ExtensionPlugin`, `ExtensionsOf` | the shapes a package's callers pass |
| `hookPoints`, `overridePoints` | the `as const` point lists, checked against the signatures |
| `composeExtensions`, `runExtended`, `chainOverrides`, `isUnextended` | the runner |
| `defineExtensionPoints`, `extensionExportName`, `RUNGS`, `EXEMPTION_REASONS` | the declaration a package exports |
| `ExtensionError`, `isExtensionFailure`, `EXTENSION_ERROR_CODES` | coded errors |
| `extensionContractCases` (`@anbase/extend/testing`) | the shared contract test |

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Wrapping a port by hand (`{ send: async (m) => { log(m); return port.send(m) } }`) | No ordering, no coded errors, and the next wrapper repeats it | `extendEmailPort(port, { hooks: { beforeSend } })` |
| Changing a result in an `after` hook | Its return value is ignored | An override: `(input, next) => adjust(await next(input))` |
| Retrying a call that failed with `HOOK_FAILED` | When `operationCompleted` is true the operation already happened | Check `operationCompleted` before retrying |
| Ejecting a package to add a log line or refuse an input | Ejecting stops fixes arriving | A hook, or ask for the extension point you need (`request-anbase-feature`) |

## Don't hand-roll this

Never wrap an `@anbase/*` port in a project-specific decorator or copy a
package's internals to change one step: use the package's extension entry,
and when the point you need does not exist, request it instead of patching.
