import { afterEach } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

const native = {
  Response: globalThis.Response,
  Request: globalThis.Request,
  Headers: globalThis.Headers,
  fetch: globalThis.fetch,
};

GlobalRegistrator.register();

// happy-dom's fetch/Response go through node:_http_client, which cannot round
// trip against Bun.serve (it aborts on the response with
// HPE_UNEXPECTED_CONTENT_LENGTH, and Bun.serve in turn refuses to dispatch a
// non-native Response, silently serving its own default page instead). Handing
// the natives straight back is what lets a server test bind a real port without
// tearing the window down: re-registering builds a *new* GlobalWindow and a new
// document, and @testing-library/dom caches document.body at module-eval, so
// every DOM file loaded after such a swap queries a detached body and fails.
Object.assign(globalThis, native);

const registeredDocument = globalThis.document;

// The failure above pointed at whichever innocent package happened to load
// after the swap, never at the file that caused it. Fail the culprit instead.
afterEach(() => {
  if (globalThis.document === registeredDocument) return;
  throw new Error(
    "This test replaced globalThis.document. @testing-library/dom captures " +
      "document.body at module-eval, so every DOM test loaded afterwards " +
      "queries a detached body and fails with an empty <body />. Swap only " +
      "the globals you need and restore them, or scope the work to a subprocess.",
  );
});
