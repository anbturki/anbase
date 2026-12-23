import { afterAll } from "bun:test";
import { TransformStream, WritableStream } from "node:stream/web";

// The repo's test preload (happy-dom) replaces these globals with Node
// stream classes, and the MCP client's SSE parser extends TransformStream
// when it loads: import this module before the client so it gets the real
// ones. A 2025-era exchange answers over SSE, so it hangs otherwise.
const replaced = {
  TransformStream: globalThis.TransformStream,
  WritableStream: globalThis.WritableStream,
};
Object.assign(globalThis, { TransformStream, WritableStream });

afterAll(() => {
  Object.assign(globalThis, replaced);
});
