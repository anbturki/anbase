import { describe, expect, test } from "bun:test";
import { createLazyStore } from "../src/lazy-store";
import type { WritableObjectStore } from "../src/object-store-port";

function namedStore(name: string): WritableObjectStore {
  return {
    kind: "local-directory",
    fetch: async () => null,
    put: async () => {},
    remove: async () => {},
    presignGet: async (key, expiresInSeconds) =>
      `${name}:${key}:${expiresInSeconds}`,
  };
}

describe("createLazyStore", () => {
  test("does not build the store until a method is called", () => {
    let built = 0;
    createLazyStore(() => {
      built += 1;
      return namedStore("s3");
    });
    expect(built).toBe(0);
  });

  test("builds once and forwards every call", async () => {
    let built = 0;
    const store = createLazyStore(() => {
      built += 1;
      return namedStore("s3");
    });
    expect(await store.presignGet("a", 60)).toBe("s3:a:60");
    expect(await store.fetch("a")).toBeNull();
    expect(built).toBe(1);
  });

  test("a build that throws rejects the call and is tried again next time", async () => {
    let attempts = 0;
    const store = createLazyStore(() => {
      attempts += 1;
      if (attempts === 1) throw new Error("S3_BUCKET is not set");
      return namedStore("s3");
    });
    await expect(store.remove("a")).rejects.toThrow("S3_BUCKET is not set");
    expect(await store.presignGet("a", 1)).toBe("s3:a:1");
  });
});
