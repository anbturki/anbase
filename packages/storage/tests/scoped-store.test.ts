import { describe, expect, test } from "bun:test";
import type { WritableObjectStore } from "../src/object-store-port";
import { createRequestScopedStore } from "../src/scoped-store";

interface Call {
  readonly store: string;
  readonly method: string;
  readonly args: readonly unknown[];
}

function recordingStore(name: string, calls: Call[]): WritableObjectStore {
  return {
    kind: "local-directory",
    async fetch(key, range) {
      calls.push({ store: name, method: "fetch", args: [key, range] });
      return null;
    },
    async put(key, bytes, contentType) {
      calls.push({
        store: name,
        method: "put",
        args: [key, bytes, contentType],
      });
    },
    async remove(key) {
      calls.push({ store: name, method: "remove", args: [key] });
    },
    async presignGet(key, expiresInSeconds) {
      calls.push({
        store: name,
        method: "presignGet",
        args: [key, expiresInSeconds],
      });
      return `${name}:${key}`;
    },
  };
}

describe("createRequestScopedStore", () => {
  test("uses the fallback outside a request scope, forwarding every argument", async () => {
    const calls: Call[] = [];
    const { store } = createRequestScopedStore({
      fallback: () => recordingStore("fallback", calls),
    });
    const bytes = new Uint8Array([1, 2]);

    await store.fetch("a", { start: 1, end: 4 });
    await store.put("b", bytes, "text/plain");
    await store.remove("c");
    const url = await store.presignGet("d", 60);

    expect(url).toBe("fallback:d");
    expect(calls).toEqual([
      { store: "fallback", method: "fetch", args: ["a", { start: 1, end: 4 }] },
      { store: "fallback", method: "put", args: ["b", bytes, "text/plain"] },
      { store: "fallback", method: "remove", args: ["c"] },
      { store: "fallback", method: "presignGet", args: ["d", 60] },
    ]);
  });

  test("builds the fallback once, on first use", async () => {
    let built = 0;
    const calls: Call[] = [];
    const { store } = createRequestScopedStore({
      fallback: () => {
        built += 1;
        return recordingStore("fallback", calls);
      },
    });
    expect(built).toBe(0);

    await store.remove("a");
    await store.remove("b");

    expect(built).toBe(1);
  });

  test("rejects when no request scope is active and no fallback is configured", async () => {
    const { store } = createRequestScopedStore();
    await expect(store.fetch("a")).rejects.toThrow(
      /no fallback was configured/,
    );
  });

  test("runWithStore scopes the store to the request, then falls back again", async () => {
    const calls: Call[] = [];
    const { store, runWithStore } = createRequestScopedStore({
      fallback: () => recordingStore("fallback", calls),
    });

    const inside = await runWithStore(recordingStore("request", calls), () =>
      store.presignGet("k", 1),
    );
    const outside = await store.presignGet("k", 1);

    expect(inside).toBe("request:k");
    expect(outside).toBe("fallback:k");
  });

  test("runWithStore never builds the fallback", async () => {
    let built = 0;
    const calls: Call[] = [];
    const { store, runWithStore } = createRequestScopedStore({
      fallback: () => {
        built += 1;
        return recordingStore("fallback", calls);
      },
    });

    await runWithStore(recordingStore("request", calls), () =>
      store.remove("k"),
    );

    expect(built).toBe(0);
  });

  test("concurrent requests each see their own store", async () => {
    const calls: Call[] = [];
    const { store, runWithStore } = createRequestScopedStore();

    const [a, b] = await Promise.all([
      runWithStore(recordingStore("a", calls), async () => {
        await Bun.sleep(10);
        return store.presignGet("k", 1);
      }),
      runWithStore(recordingStore("b", calls), () => store.presignGet("k", 1)),
    ]);

    expect(a).toBe("a:k");
    expect(b).toBe("b:k");
  });

  test("two scoped stores do not share a scope", async () => {
    const calls: Call[] = [];
    const first = createRequestScopedStore();
    const second = createRequestScopedStore({
      fallback: () => recordingStore("second-fallback", calls),
    });

    const url = await first.runWithStore(recordingStore("first", calls), () =>
      second.store.presignGet("k", 1),
    );

    expect(url).toBe("second-fallback:k");
  });
});
