---
name: anbase-storage
description: Use when a Bun/TypeScript service needs to read, write, or delete binary objects/files - uploads, attachments, generated assets, or any "put bytes under a key, fetch them back, optionally as a byte range, optionally via a signed URL" need. @anbase/storage is an object-storage port (fetch/put/remove/presignGet) with an S3-compatible adapter (via Bun's built-in Bun.S3Client, works against AWS S3, R2, MinIO, any S3-compatible endpoint) and a path-traversal-guarded local-directory adapter for dev/no-cloud-backend setups, plus direct browser uploads (presigned PUT and multipart upload, SigV4 on Web Crypto, so it runs on Cloudflare Workers) and the bucket CORS policy they need. Reach for this before hand-rolling S3 SDK calls, a SigV4 presigner, raw node:fs file writes for "storage", or your own path-join-and-hope-it's-safe key resolution.
---

# @anbase/storage

An object-storage port - byte-range `fetch`, `put`, `remove`, and presigned `GET` URLs - with three adapters: `s3CompatibleStore` (any S3-compatible backend), `localDirectoryStore` (plain filesystem, path-traversal guarded) and `r2BindingStore` (a Cloudflare Workers R2 binding, no Bun needed). A second port, `DirectUploadStore`, signs uploads the client sends straight to the bucket, through `s3SignedUploads` (see "Direct browser uploads").

See the `anbase` skill for how to install it and how to propose changes.

## Port and adapters

- `object-store-port.ts` exports `ByteRange`, `StoredObject`, `ObjectStore` (read-only: `fetch`/`remove`/`presignGet`), `WritableObjectStore extends ObjectStore` (adds `put`), and `STORAGE_ADAPTERS` (`["s3-compatible", "r2-binding", "local-directory"]`, type `StorageAdapter`), the store adapters below, for a project that picks one from config.
- `adapters/s3-compatible.ts` exports `s3CompatibleStore(config: S3CompatibleConfig): WritableObjectStore`. Uses the **global `Bun.S3Client`** - a Bun runtime global, no import needed, and only available under Bun (not Node). `S3CompatibleConfig` is `{ accessKeyId, secretAccessKey, bucket, endpoint, region?, sessionToken? }`.
- `adapters/local-directory.ts` exports `localDirectoryStore(rootDir: string): WritableObjectStore`. Every key is resolved through `pathIn` before touching disk.
- `adapters/r2-binding.ts` exports `r2BindingStore(bucket: R2BucketLike): WritableObjectStore` - the only adapter that runs on Cloudflare Workers (the other two need the `Bun` global). Pass the R2 binding itself (`r2BindingStore(env.UPLOADS)`); `R2BucketLike` is a structural slice of Cloudflare's `R2Bucket`, which a real binding satisfies, so this package has no `@cloudflare/workers-types` dependency. The binding authenticates itself, so no S3 keys - and it cannot presign (presigning needs S3 credentials and SigV4 on the S3 endpoint), so `presignGet` is `null` unless `r2BindingStore(bucket, { signer })` is given a signer such as `s3SignedUploads`. A `ByteRange` maps to R2's `{ offset, length: end - start }`; `end` is exclusive on every adapter, as in `Blob.slice`.
- `scoped-store.ts` exports `createRequestScopedStore(options?: RequestScopedStoreOptions): RequestScopedStore` = `{ store, runWithStore }` - one `WritableObjectStore` that resolves per request. See "A store per request" below.
- `lazy-store.ts` exports `createLazyStore(build: () => WritableObjectStore): WritableObjectStore` - a store whose real store is built on its first method call. See "A store built on first use" below.
- `direct-upload-port.ts` exports `DirectUploadStore` (`presignGet`, `presignPut`, `createMultipartUpload`, `presignUploadPart`, `completeMultipartUpload`, `abortMultipartUpload`), `PresignedUpload`, `UploadedPart`, `MULTIPART_LIMITS` and `PRESIGN_EXPIRY_LIMITS`; `adapters/s3-signed-uploads.ts` exports `s3SignedUploads(config: S3SignedUploadsConfig): DirectUploadStore`, `S3_ADDRESSING` and `S3_SIGNED_UPLOADS_DEFAULTS`; `S3RequestError` and `S3_OPERATIONS` describe a refused call; `cors.ts` (also `@anbase/storage/cors`) exports `directUploadCors`, `CORS_METHODS` and `DIRECT_UPLOAD_CORS_DEFAULTS`.
- `path-in.ts` exports `pathIn(rootDir, key): string` - resolves `key` under `rootDir` and **throws** if the resolved path escapes `rootDir` (via `..` segments, an absolute key like `/etc/passwd`, or a sibling directory that merely shares the root's string prefix).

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

## A store per request (Cloudflare Workers)

An R2 binding only exists inside `fetch(request, env)`, so a store cannot be built once at module scope. `createRequestScopedStore` gives module code one `store` to import as usual:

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

- `store` uses the store `runWithStore(store, fn)` scoped to the current request, else the `fallback`.
- The fallback is built lazily, once, on first use outside a request, and never while a request scope is active.
- No scope and no `fallback`: every method rejects with `no request-scoped store is active and no fallback was configured`.
- Each call gets its own `AsyncLocalStorage`, so two scoped stores never share a scope.
- Needs `node:async_hooks`: on Workers, `nodejs_compat` is on by default from compatibility date `2026-08-04`.
- The `anbase` CLI's `storage` module generates this (`runWithBucket`) when `backend-workers` is applied (see `anbase-cli`). The generated `storage.ts` builds the S3 store on first use, on Bun and Workers alike (see "A store built on first use"). `storage.r2Jurisdiction` (default unset) writes each bucket's `jurisdiction` (`eu`, `fedramp` or `us`).

## A store built on first use

Use `createLazyStore` when the module that exports your store is imported by code that may run without the store's settings: tests, scripts, a CI job, a tool that loads the app to read its routes. `s3CompatibleStore` itself only reads its config (`new Bun.S3Client` makes no request until a file method needs one, per Bun's S3 docs), but the code that gathers the config, usually `loadEnv`, throws at import when a variable is missing.

```ts
import { loadEnv } from "@anbase/env";
import { createLazyStore, s3CompatibleStore, type WritableObjectStore } from "@anbase/storage";
import { z } from "zod";

function s3Env() {
  return loadEnv(z.object({ S3_BUCKET: z.string(), S3_ENDPOINT: z.string(), S3_ACCESS_KEY_ID: z.string(), S3_SECRET_ACCESS_KEY: z.string() }));
}

function s3Store(): WritableObjectStore {
  const env = s3Env();
  return s3CompatibleStore({ bucket: env.S3_BUCKET, endpoint: env.S3_ENDPOINT, accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY });
}

export const storage = createLazyStore(s3Store);   // importing this reads no env

// Optional, in the server's entry: fail at startup instead of on the first upload.
export function assertStorageConfigured(): void {
  s3Env();
}
```

| Behaviour | Detail |
|---|---|
| When `build` runs | on the first `fetch`, `put`, `remove` or `presignGet`, never at `createLazyStore` |
| How often | once; later calls reuse the store |
| `build` throws | that call rejects with the error; the next call runs `build` again |
| With a request scope | `createRequestScopedStore({ fallback })` builds its `fallback` through `createLazyStore`, so the same rules apply to it |

The trade-off: a missing setting surfaces on the first storage call, not at import. Call a check like `assertStorageConfigured()` in the server's entry where a late failure would hurt; the CLI's `storage` module does this for you (`storage.checkAtStartup`, default `true`, see `anbase-cli`).

A project whose `apps/backend/src/lib/storage.ts` came from the CLI's `storage` module before 0.3.0 builds the store at import. To adopt:

```sh
anbase upgrade storage            # dry run: storage.ts as fast-forward (merged when edited), a range bump for @anbase/storage
anbase upgrade storage --apply
```

The file moves to the lazy form, `@anbase/storage` is raised to the release with `createLazyStore`, and `apps/backend/src/index.ts` (fast-forward while unedited) gains the startup check, so the server still fails at boot on a missing `S3_*` value, as before. No env var, secret or migration changes. To drop the boot check (a backend that starts without storage configured):

```sh
anbase upgrade storage --answer storage.checkAtStartup=false --apply
```

An edited entry is left alone with a warning; add `import { assertStorageConfigured } from "./lib/storage";` and call it before `serve` yourself.

## Direct browser uploads: presigned PUT and multipart (any runtime, Workers included)

Use `s3SignedUploads` when a browser (or any client) must upload a file the server should never carry: a Worker request body stops at 100 MB on the Free and Pro plans (200 MB on Business; developers.cloudflare.com/workers/platform/limits/), and streaming gigabytes through a Bun process costs memory and time. The server signs URLs; the client sends the bytes straight to the bucket. It signs with AWS Signature Version 4 on Web Crypto and calls the S3 API with `fetch`, so it runs on Cloudflare Workers, Bun and Node alike, with no SDK and no `Bun` global. It works against any S3-compatible API: Cloudflare R2, AWS S3, MinIO, Tigris.

Do not use it for small server-side writes (use `put`), or when the client cannot reach the bucket's S3 endpoint.

```ts
import { MULTIPART_LIMITS, s3SignedUploads } from "@anbase/storage";

const uploads = s3SignedUploads({
  accessKeyId: env.S3_ACCESS_KEY_ID,          // an R2 API token's id
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,  // the SHA-256 of the token's value
  bucket: "media",
  endpoint: "https://<account-id>.r2.cloudflarestorage.com",
});

// One request, up to 5 GiB: the browser PUTs to url with exactly these headers.
const { url, headers } = await uploads.presignPut("videos/a.mp4", 900, { contentType: "video/mp4" });

// Larger: create on the server, the browser PUTs each part, the server completes.
const uploadId = await uploads.createMultipartUpload("videos/big.mp4", { contentType: "video/mp4" });
const partUrl = await uploads.presignUploadPart("videos/big.mp4", uploadId, 1, 3600);
// browser: const res = await fetch(partUrl, { method: "PUT", body: chunk }); res.headers.get("etag")
await uploads.completeMultipartUpload("videos/big.mp4", uploadId, [
  { partNumber: 1, etag: '"<etag of part 1>"' },
  { partNumber: 2, etag: '"<etag of part 2>"' },
]);
// or, to give up: await uploads.abortMultipartUpload("videos/big.mp4", uploadId);

const download = await uploads.presignGet("videos/big.mp4", 300);
```

Checked against a real S3-compatible server with signature checking on: presigned PUT and GET, a PUT with another Content-Type refused with 403, a 5 MiB + 1.2 KB two-part upload completed byte for byte, and `completeMultipartUpload` after `abortMultipartUpload` failing with `NoSuchUpload`. The signer reproduces AWS's published SigV4 examples and Bun's own `S3Client.presign` output.

| `S3SignedUploadsConfig` field | Type | Default | Effect |
|---|---|---|---|
| `accessKeyId`, `secretAccessKey` | string | required | the S3 credentials; for R2, an R2 API token's id and the SHA-256 hex of its value |
| `bucket` | string | required | the bucket every key lives in |
| `endpoint` | string | required | the S3 API origin, no path: `https://<account-id>.r2.cloudflarestorage.com`, `https://s3.<region>.amazonaws.com`. A path, query or credentials in it is refused |
| `region` | string | `"auto"` | the SigV4 region; R2 takes `auto`, AWS the bucket's region |
| `sessionToken` | string | none | signed in as `X-Amz-Security-Token`, for temporary credentials |
| `addressing` | `S3_ADDRESSING.path` or `S3_ADDRESSING.virtualHost` | `path` | `https://<endpoint>/<bucket>/<key>` (R2, MinIO) or `https://<bucket>.<endpoint host>/<key>` |
| `fetch` | `(url, init) => Promise<Response>` | global `fetch` | the transport for create, complete and abort |
| `now` | `() => Date` | the clock | the signing time |

| Method | Calls the bucket | Returns |
|---|---|---|
| `presignGet(key, expiresInSeconds)` | no | a URL |
| `presignPut(key, expiresInSeconds, { contentType?, contentLength?, headers? })` | no | `{ url, headers }`: every signed header, lowercase; send them exactly |
| `createMultipartUpload(key, { contentType?, headers? })` | `POST ?uploads` | the upload id; the headers become the finished object's |
| `presignUploadPart(key, uploadId, partNumber, expiresInSeconds, { contentLength? })` | no | a URL the client PUTs one part to |
| `completeMultipartUpload(key, uploadId, parts)` | `POST ?uploadId` | nothing; parts are sent in ascending order whatever order you pass |
| `abortMultipartUpload(key, uploadId)` | `DELETE ?uploadId` | nothing |

Signed options:

| Option | Type | Effect |
|---|---|---|
| `contentType` | string | shorthand for a signed `content-type`. Without it, the upload may carry any type: pass it whenever the type matters |
| `contentLength` | integer: 0 to `SINGLE_PUT_LIMITS.maxBytes` on `presignPut`, 1 to `MULTIPART_LIMITS.maxPartBytes` on a part | signed as `content-length`, so a body of another size breaks the signature. A browser sets `Content-Length` itself from the body; the returned header is for other clients |
| `headers` | record of header to value | more signed headers: `content-disposition`, `cache-control`, `x-amz-meta-*`, `x-amz-checksum-sha256`. Names are lowercased. Refused: the headers the signer sets (`authorization`, `x-amz-date`, `x-amz-content-sha256`, `x-amz-security-token`); the Fetch standard's forbidden request headers (`host`, `origin`, `cookie`, `content-length`, `transfer-encoding` and the rest, plus any `proxy-` or `sec-` name), which a browser drops so the signature would always fail; a Content-Type given twice; and any value (or `contentType`) outside printable ASCII, since a browser sends header bytes as Latin-1 while the signature hashes UTF-8: write a non-ASCII filename as `filename*=UTF-8''r%C3%A9sum%C3%A9.pdf` (RFC 5987) |

Enforcement: R2 documents that a presigned PUT with another `Content-Type` fails with 403 (checked here against a signature-checking S3 server too). It does not document the same for `Content-Length`, which S3 enforces; treat the size limit as unverified on R2 until you have checked it on a live bucket. When size matters, `HEAD` the object after a single PUT, or list the parts (`ListParts`) before `completeMultipartUpload`, and refuse what is too big.

Limits, exported so a client can size its parts:

| Export | Value | Source |
|---|---|---|
| `PRESIGN_EXPIRY_LIMITS` | `minSeconds: 1`, `maxSeconds: 604800` (7 days); outside it the call throws | SigV4, and R2's presigned URL docs |
| `SINGLE_PUT_LIMITS` | `maxBytes`: 5 GiB less 5 MiB | R2's single-part upload limit (developers.cloudflare.com/r2/platform/limits/), under S3's 5 GiB |
| `MULTIPART_LIMITS` | `minPartBytes: 5 MiB` (every part but the last), `maxPartBytes: 5 GiB`, `maxParts: 10000`; part numbers outside 1-10000 throw | S3 and R2 multipart limits; every part but the last must also be the same size on R2 |

A refused call throws `S3RequestError` with `operation` (`S3_OPERATIONS`), the HTTP `status` and the S3 `code` (`NoSuchUpload`, `InvalidPart`, `EntityTooSmall`...); `CompleteMultipartUpload` answering 200 with an `<Error>` body counts as refused. The message never holds a key or credential.

### Presigning the R2 binding's GETs

`r2BindingStore(bucket, { signer })` takes anything with `presignGet` and uses it for the store's `presignGet`, so a Worker that reads through its binding still hands out download URLs:

```ts
const store = r2BindingStore(env.MEDIA, { signer: uploads });
await store.presignGet("videos/big.mp4", 300); // a URL, where it was null
```

### The bucket's CORS policy

A browser upload is cross-origin, so the bucket needs a CORS rule allowing `PUT` and the signed `content-type` from your app's origins and exposing `ETag` (the client reads each part's ETag to complete a multipart upload). `directUploadCors` (also on the subpath `@anbase/storage/cors`, which loads nothing else) builds it in the shape `wrangler r2 bucket cors set` reads and Cloudflare's API returns:

```ts
import { directUploadCors } from "@anbase/storage/cors";

await Bun.write("cors.json", JSON.stringify(directUploadCors({ origins: ["https://app.example.com"] })));
// then: bunx wrangler r2 bucket cors set media --file cors.json
```

| `DirectUploadCorsOptions` field | Default | Effect |
|---|---|---|
| `origins` | required, at least one; each `*` or an http(s) origin with no path (`CORS_ORIGIN_SOURCE`) | `allowed.origins` |
| `methods` | `["PUT"]` (`CORS_METHODS`: GET, PUT, POST, DELETE, HEAD) | `allowed.methods`; add `GET` for browser `fetch` of presigned GETs |
| `headers` | `["content-type"]` | `allowed.headers` |
| `exposeHeaders` | `["ETag"]` | `exposeHeaders` |
| `maxAgeSeconds` | `3600`, at most `CORS_MAX_AGE_LIMIT_SECONDS` (86400) | preflight cache |

`DIRECT_UPLOAD_CORS_DEFAULTS` is the one table: the CLI's `terraform` module, which owns a generated project's bucket CORS through its `r2Cors` and `r2CorsExposeHeaders` answers, checks the storage bucket against it and warns with the exact answer to add (see `anbase-cli`, "Direct uploads", and `anbase-terraform`).

### In a generated project

`anbase add storage --answer storage.directUploads=true` (or `anbase upgrade storage --answer storage.directUploads=true --apply`) makes `apps/backend/src/lib/storage.ts` export `uploads()`, built on first use from the same `S3_*` settings, and, with `backend-workers`, gives the R2 binding store that signer. See `anbase-cli`, "Direct uploads".

Gotchas:

- Presigned URLs work only on the S3 API host (`<account-id>.r2.cloudflarestorage.com`), never on an R2 custom domain or `r2.dev`.
- R2 aborts an unfinished multipart upload after 7 days by default; abort ones you give up on sooner.
- The ETag must be sent back exactly as the part's PUT answered it, quotes included; a browser can read it only when the CORS rule exposes `ETag`.
- R2 multipart parts are not interchangeable with uploads the Workers binding's `createMultipartUpload` started: Cloudflare documents no interoperability, so keep one upload on one API.
- A presigned URL carries the access key id and a signature, never the secret; anyone holding it can make that one request until it expires, so keep expiries short and never log it.
- The server chooses every object key (a random id under a prefix the caller may write), never the client, and remembers which caller an upload id belongs to. Check that binding before `presignUploadPart`, `completeMultipartUpload` or `abortMultipartUpload`: the upload id alone is not proof of ownership.
- A presign without `contentType` accepts any type, `text/html` included; serve user uploads from a separate origin, or with `content-disposition: attachment` signed in `headers`.
- `r2BindingStore`'s `signer` signs with the S3 settings it was built from, not the binding: the generated `storage.ts` uses `S3_BUCKET`, so each Worker environment's `S3_BUCKET` must be the bucket its binding names. A staging Worker with production's `S3_BUCKET` signs uploads into production. The binding cannot say which bucket it is, so nothing checks this for you.
- The signer is written here, on Web Crypto, because no library passed: `aws4fetch` has had no release or commit within a year; `@smithy/signature-v4` 5.7.4 resolves `@smithy/core/serde` to its Node entry under wrangler (imports `node:crypto`, `node:fs`, `node:stream`), so it breaks on Workers without `nodejs_compat`, and adds 1.8 MB; `@aws-crypto/sha256-js` and `sha256-browser` have had no release since 2023-10-16. Its tests pin it to AWS's published examples and to Bun's own `S3Client.presign`.

## Extension points

Change what a store call does without forking the package or writing an
adapter. Reach for the lowest rung that works (the contract every package
follows is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another backend (GCS, a database blob table) | adapter | any object implementing `WritableObjectStore` |
| Allow only some content types, scan uploads, prefix keys per customer, count reads | hook | `beforeFetch`, `afterFetch`, `beforePut`, `afterPut`, `beforeRemove`, `afterRemove`, `beforePresignGet`, `afterPresignGet`, `onError` |
| Replace or wrap a call (serve a key from a cache, refuse presigning) | override | `fetch`, `put`, `remove`, `presignGet`, each gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendObjectStore(store, extensions)` adds them around any
`WritableObjectStore`: every adapter here, `createLazyStore`'s and
`createRequestScopedStore`'s `store` included. With no `extensions`, or ones
that add nothing, it returns `store` itself. `DirectUploadStore` takes no
extensions yet.

```ts
import { extendObjectStore, s3CompatibleStore, type StoragePlugin } from "@anbase/storage";

class ContentTypeRefusedError extends Error {
  readonly code = "CONTENT_TYPE_REFUSED";
}

const imagesOnly: StoragePlugin = {
  id: "images-only",
  hooks: {
    beforePut: (call) => {
      if (!call.contentType.startsWith("image/")) throw new ContentTypeRefusedError(call.contentType);
    },
  },
};

const store = extendObjectStore(s3CompatibleStore(config), {
  plugins: [imagesOnly],
  hooks: { afterPut: (_result, event) => metrics.bytesStored(event.input.bytes.byteLength) },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeFetch` | hook | `(call: { key, range? }, context) => { key, range? } \| void` | none | runs before `fetch(key, range)`; return a replacement call, nothing to keep it, or throw a coded error to refuse |
| `afterFetch` | hook | `(result: StoredObject \| null, event: { input }) => void` | none | runs after `fetch`; `null` means the key does not exist |
| `beforePut` | hook | `(call: { key, bytes, contentType }, context) => { key, bytes, contentType } \| void` | none | runs before `put`; replace or refuse as above |
| `afterPut` | hook | `(result: void, event: { input }) => void` | none | runs after the object is stored; observes only |
| `beforeRemove` | hook | `(call: { key }, context) => { key } \| void` | none | runs before `remove(key)` |
| `afterRemove` | hook | `(result: void, event: { input }) => void` | none | runs after `remove` |
| `beforePresignGet` | hook | `(call: { key, expiresInSeconds }, context) => { key, expiresInSeconds } \| void` | none | runs before `presignGet`; lower `expiresInSeconds` or refuse |
| `afterPresignGet` | hook | `(result: string \| null, event: { input }) => void` | none | runs after `presignGet`; `null` means the adapter cannot presign |
| `onError` | hook | `(error, event: { op: "fetch" \| "put" \| "remove" \| "presignGet", phase: "before" \| "operation", input }) => void` | none | sees every failed call, a refusing before hook included; the original error is rethrown after it |
| `fetch`, `put`, `remove`, `presignGet` | override | `(call, next) => result` | the adapter's method | replaces the call; `next(call)` runs the adapter (or the override before this one) |

The hook context is empty: hooks see the call and its outcome, never the
bucket's credentials. Plugins (`StoragePlugin`: `id`, optional `requires`,
`hooks`, `overrides`) run in list order before the caller's own hooks; the
caller's own override is outermost. Errors carry a stable `code`:
`HOOK_FAILED` (with `operationCompleted: true` from an after hook: the
object was already written or removed), and `PLUGIN_DUPLICATE`,
`PLUGIN_REQUIRES`, `INVALID_PLUGIN_ID`, `UNKNOWN_EXTENSION_POINT` when the
store is built. Exported for listing them: `STORAGE_HOOK_POINTS`,
`STORAGE_OVERRIDE_POINTS`, `STORAGE_OPERATIONS` and
`STORAGE_EXTENSION_POINTS`.

Adopting it: `bun update @anbase/storage`; `@anbase/extend` comes with it as
a peer dependency. Nothing changes until something passes extensions. In a
generated backend, wrap the store `src/lib/storage.ts` exports.

Gotchas:

- The adapter still checks the key a before hook returns: a
  `localDirectoryStore` refuses one that leaves its root (`key escapes
  rootDir`), whichever hook built it.
- Never read `result.stream` in `afterFetch`: it is read once, by the
  caller. Wrap it in an override instead (`tee()` the stream).
- `beforePut` sees `bytes` as given: a scan that reads them is fine, a hook
  that returns other bytes replaces the object.
- Hooks do not run on presigned URLs a client uses directly: a browser PUT
  to a `DirectUploadStore` URL never passes `beforePut`.

## Handling `fetch`'s and `presignGet`'s `null` cases (the likely real mistake)

Both nullable returns are real, expected outcomes - not errors - and a caller must branch on them, not just chain off the result:

```ts
const object = await store.fetch(key);
if (object === null) {
  // key does not exist - a plain not-found, not an exception
  return notFoundResponse();
}
return new Response(object.stream, { headers: { "content-type": object.contentType } });
```

```ts
const url = await store.presignGet(key, 3600);
if (url === null) {
  // this adapter has no notion of a presigned URL at all - localDirectoryStore
  // ALWAYS returns null here. Fall back to streaming bytes through fetch()
  // instead of assuming every adapter can hand back a redirect URL.
  return streamViaFetch(store, key);
}
return Response.redirect(url);
```

Any code path that calls `presignGet` and unconditionally does `res.redirect(url)` or `new URL(url)` will throw/misbehave the moment it runs against `localDirectoryStore` - always check for `null` first.

## Path-traversal guard (`pathIn`)

`localDirectoryStore` never touches the filesystem with a raw, caller-supplied key - every operation resolves it through `pathIn(rootDir, key)` first, which throws on `..` escapes, absolute-path keys, and prefix-sharing sibling directories (`/data/objects` vs `/data/objects-evil`). A key that fails this check throws synchronously before any disk I/O happens; `fetch`/`put`/`remove` all inherit this guard automatically - you don't need to sanitize keys yourself before calling them.

## Notes from the adapters' own behavior

- `remove()` on `localDirectoryStore` is idempotent - removing an already-missing key resolves rather than throwing (it swallows `ENOENT` specifically, re-throwing anything else).
- `fetch(key, range)` on both adapters passes `contentType` explicitly into `Blob.slice` - `Blob.slice` resets `type` to `""` unless you pass it through, so a byte-range read still reports the right content type.
- `s3CompatibleStore`'s `put` sets content type via `client.file(key, { type: contentType }).write(bytes)`; `localDirectoryStore`'s `put` has no side channel to persist a content type on disk, so `contentType` is accepted there for port conformance only - a subsequent `fetch` gets its type from Bun's own extension-based sniffing.

## Common mistakes

| Mistake | Fix |
|---|---|
| Treating `presignGet`'s `null` return as "this call failed" | It's a legitimate outcome for adapters with no presigning concept (always `null` on `localDirectoryStore`, and on `r2BindingStore` without a `signer`) - branch on `null` and stream via `fetch` instead |
| Streaming a large browser upload through the Worker or server | A Worker request body stops at 100 MB on the Free and Pro plans; presign it with `s3SignedUploads` (`presignPut`, or multipart for anything bigger) and let the browser send it to the bucket |
| Presigned PUT fails with 403 `SignatureDoesNotMatch` | The browser sent a different `Content-Type` (or none) than `presignPut` signed: send the returned `headers` exactly |
| Multipart completes with `InvalidPart`, or the browser cannot read `ETag` | The bucket's CORS rule must expose `ETag` (`directUploadCors` does), and each ETag goes back with its quotes |
| Presigned URL on an R2 custom domain | Presigning works only on `<account-id>.r2.cloudflarestorage.com`; pass that as `endpoint` |
| Redirecting/using a presigned URL without a `null` check | Guard with `if (url === null) { /* fall back to fetch */ }` before using it |
| Treating `fetch`'s `null` as an error to catch/throw | It means "key does not exist" - a normal not-found outcome, handle it as a branch, not a `try/catch` |
| `import { S3Client } from "bun"` or similar for the S3 adapter | Don't - `Bun.S3Client` is a **global**, available automatically under the Bun runtime only; no import statement needed or possible |
| Building an S3 store at module scope from `loadEnv` | Every import of the module then needs every `S3_*` variable, so tests and tools that never touch storage fail to load; wrap the factory in `createLazyStore` |
| Building `r2BindingStore(env.BUCKET)` at module scope on Workers | There is no `env` at module scope; wrap each request in `createRequestScopedStore`'s `runWithStore` and import its `store` |
| Hand-joining `rootDir + "/" + key` for a local file path | Use `pathIn(rootDir, key)` (or just call the adapter, which already does this) - manual joining is exactly the path-traversal hole this package closes |

## Don't hand-roll this

Don't write raw AWS SDK / S3 client calls or a hand-written SigV4 presigner for a project's object storage, and don't write your own `node:fs`-based "local storage" with manual `path.join` and no traversal check - `@anbase/storage` already covers both, with the traversal guard tested against `..`, absolute paths, and prefix-sharing siblings.
