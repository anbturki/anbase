import { describe, expect, test } from "bun:test";
import {
  type R2BucketLike,
  type R2RangeLike,
  r2BindingStore,
} from "../src/adapters/r2-binding";

interface StoredEntry {
  bytes: Uint8Array;
  contentType?: string;
}

function fakeBucket(): R2BucketLike & {
  entries: Map<string, StoredEntry>;
  ranges: (R2RangeLike | undefined)[];
} {
  const entries = new Map<string, StoredEntry>();
  const ranges: (R2RangeLike | undefined)[] = [];
  return {
    entries,
    ranges,
    async get(key, options) {
      ranges.push(options?.range);
      const entry = entries.get(key);
      if (!entry) return null;
      const range = options?.range;
      const start = range?.offset ?? 0;
      const end =
        range?.length === undefined ? undefined : start + range.length;
      return {
        body: new Blob([entry.bytes.slice(start, end)]).stream(),
        httpMetadata: { contentType: entry.contentType },
      };
    },
    async put(key, value, options) {
      entries.set(key, {
        bytes: value,
        contentType: options?.httpMetadata?.contentType,
      });
    },
    async delete(key) {
      entries.delete(key);
    },
  };
}

async function text(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}

describe("r2BindingStore", () => {
  test("round-trips bytes and content type", async () => {
    const store = r2BindingStore(fakeBucket());
    await store.put("a.txt", new TextEncoder().encode("hello"), "text/plain");

    const object = await store.fetch("a.txt");
    expect(object?.contentType).toBe("text/plain");
    expect(await text(object?.stream as ReadableStream<Uint8Array>)).toBe(
      "hello",
    );
  });

  test("maps an exclusive-end ByteRange to offset/length", async () => {
    const bucket = fakeBucket();
    const store = r2BindingStore(bucket);
    await store.put(
      "digits.txt",
      new TextEncoder().encode("0123456789"),
      "text/plain",
    );

    const object = await store.fetch("digits.txt", { start: 2, end: 5 });
    expect(bucket.ranges.at(-1)).toEqual({ offset: 2, length: 3 });
    expect(await text(object?.stream as ReadableStream<Uint8Array>)).toBe(
      "234",
    );
  });

  test("an open-ended range reads to the end", async () => {
    const bucket = fakeBucket();
    const store = r2BindingStore(bucket);
    await store.put(
      "digits.txt",
      new TextEncoder().encode("0123456789"),
      "text/plain",
    );

    const object = await store.fetch("digits.txt", { start: 7 });
    expect(bucket.ranges.at(-1)).toEqual({ offset: 7 });
    expect(await text(object?.stream as ReadableStream<Uint8Array>)).toBe(
      "789",
    );
  });

  test("a missing key is null, and a missing content type falls back", async () => {
    const bucket = fakeBucket();
    const store = r2BindingStore(bucket);
    expect(await store.fetch("nope")).toBeNull();

    bucket.entries.set("raw", { bytes: new Uint8Array([1]) });
    expect((await store.fetch("raw"))?.contentType).toBe(
      "application/octet-stream",
    );
  });

  test("remove deletes and presignGet is null", async () => {
    const bucket = fakeBucket();
    const store = r2BindingStore(bucket);
    await store.put("a", new Uint8Array([1]), "application/octet-stream");
    await store.remove("a");
    expect(bucket.entries.has("a")).toBe(false);
    expect(await store.presignGet("a", 60)).toBeNull();
  });

  test("presignGet goes through a signer when one is given", async () => {
    const asked: [string, number][] = [];
    const store = r2BindingStore(fakeBucket(), {
      signer: {
        async presignGet(key, expiresInSeconds) {
          asked.push([key, expiresInSeconds]);
          return `https://signed.example/${key}`;
        },
      },
    });
    expect(await store.presignGet("a.mp4", 300)).toBe(
      "https://signed.example/a.mp4",
    );
    expect(asked).toEqual([["a.mp4", 300]]);
  });
});
