# @anbase/query

A hexagonal `@tanstack/react-query` wrapper: `useApiQuery`/`useApiMutation`
hook factories over a swappable `ResponseUnwrapPort` (eden-treaty or plain
passthrough), an SSR-safe `getQueryClient()` singleton, and a query-key
factory. See the `anbase-query` skill for full usage, the port/adapter
design, and common mistakes.

```ts
import { createApiHooks, createResponseUnwrapPort } from "@anbase/query";

const unwrapPort = createResponseUnwrapPort("eden-treaty"); // or "passthrough"
export const { useApiQuery, useApiMutation } = createApiHooks(unwrapPort);
```

`createApiHooks` builds both hooks from the one port passed in, so they can't
end up built from two different ports. Reach for the underlying
`createUseApiQuery`/`createUseApiMutation` factories directly only when an
app genuinely talks to two backends with different response shapes.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.
