# @anbase/storage

An object-storage port: byte-range fetch, put, remove, and presigned GET URLs,
with an S3-compatible adapter and a path-traversal-guarded local-directory
adapter.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Usage

```ts
import { s3CompatibleStore, localDirectoryStore } from "@anbase/storage";

const store = s3CompatibleStore({
  accessKeyId: "...",
  secretAccessKey: "...",
  bucket: "my-bucket",
  endpoint: "https://s3.us-east-1.amazonaws.com",
});

// or, with no object-storage backend at all:
const store = localDirectoryStore("/var/data/objects");

await store.put("path/to/key", bytes, "application/octet-stream");
const object = await store.fetch("path/to/key");
const partial = await store.fetch("path/to/key", { start: 0, end: 1023 });
const url = await store.presignGet("path/to/key", 3600);
await store.remove("path/to/key");
```

`fetch` returns `null` when the key does not exist - a plain not-found is an
expected outcome, not an error. `presignGet` returns `null` when the adapter
has no notion of a presigned URL at all (the local-directory adapter always
returns `null`): the caller falls back to streaming bytes through `fetch`.

`localDirectoryStore` resolves every key against its root directory with
`pathIn` and rejects a key that tries to escape it via `..` or an absolute
path.

## A store built on first use

`createLazyStore(build)` returns a store that calls `build` on its first
method call, once, so a module exporting it imports cleanly where the real
store's settings are missing (tests, scripts). A `build` that throws rejects
that call and runs again on the next one:

```ts
export const storage = createLazyStore(() =>
  s3CompatibleStore(loadS3Config()),
);
```

## A store per request

On Cloudflare Workers an R2 binding only exists inside `fetch(request, env)`,
so a store cannot be built once at module scope. `createRequestScopedStore`
gives one `store` that module code imports as usual; `runWithStore` scopes a
store to the current request through `AsyncLocalStorage`, and outside any
request `store` uses the lazy `fallback`:

```ts
import {
  createRequestScopedStore,
  r2BindingStore,
  s3CompatibleStore,
} from "@anbase/storage";

const scoped = createRequestScopedStore({
  fallback: () => s3CompatibleStore({ /* ... */ }),
});

export const storage = scoped.store;

// in the Worker's fetch handler
scoped.runWithStore(r2BindingStore(env.BUCKET), () => handle(request));
```

The fallback is built once, on first use outside a request, and never while
a request scope is active. With no scope and no `fallback`, every method
rejects. Two scoped stores never share a scope. On Workers,
`node:async_hooks` needs `nodejs_compat` (on by default from compatibility
date 2026-08-04).

## Direct browser uploads

`s3SignedUploads(config)` returns a `DirectUploadStore`: presigned GET and
PUT URLs plus multipart uploads (`createMultipartUpload`,
`presignUploadPart`, `completeMultipartUpload`, `abortMultipartUpload`),
signed with SigV4 on Web Crypto, so it runs on Cloudflare Workers as well as
Bun and Node. The browser sends the bytes straight to the bucket; the server
only signs and, for multipart, creates and completes.

```ts
import { s3SignedUploads } from "@anbase/storage";
import { directUploadCors } from "@anbase/storage/cors";

const uploads = s3SignedUploads({
  accessKeyId: "...",
  secretAccessKey: "...",
  bucket: "media",
  endpoint: "https://<account-id>.r2.cloudflarestorage.com",
});

const { url, headers } = await uploads.presignPut("a.mp4", 900, {
  contentType: "video/mp4",
});

// The bucket needs CORS for browser uploads: `wrangler r2 bucket cors set media --file cors.json`.
await Bun.write(
  "cors.json",
  JSON.stringify(directUploadCors({ origins: ["https://app.example.com"] })),
);
```

`r2BindingStore(bucket, { signer: uploads })` presigns the binding's GETs
through it. Limits (`MULTIPART_LIMITS`, `PRESIGN_EXPIRY_LIMITS`) and every
option are in the `anbase-storage` skill.
