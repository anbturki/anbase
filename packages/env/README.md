# @anbase/env

Fail-fast environment loading: parse `process.env` against a Zod schema once,
at boot, and never log a value.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Usage

```ts
import { loadEnv } from "@anbase/env";
import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  LOG_LEVEL: z.string().optional(),
});

export const env = loadEnv(EnvSchema);
```

A malformed or missing key throws `ConfigError` naming the offending keys and
what's wrong with them - never the values, so a bad secret can't leak into a
startup log. Pass a second argument to parse something other than
`process.env` (a test fixture, a `.dev.vars` object).
