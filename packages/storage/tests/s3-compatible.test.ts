import { describe, expect, test } from "bun:test";
import { s3CompatibleStore } from "../src/adapters/s3-compatible";
import type { WritableObjectStore } from "../src/object-store-port";

const CONFIG = {
  accessKeyId: "test-access-key",
  secretAccessKey: "test-secret-key",
  bucket: "test-bucket",
  endpoint: "http://localhost:9000",
};

describe("s3CompatibleStore", () => {
  test("constructs without throwing given a valid-shaped config", () => {
    expect(() => s3CompatibleStore(CONFIG)).not.toThrow();
  });

  test("constructs with an optional region and session token", () => {
    expect(() =>
      s3CompatibleStore({
        ...CONFIG,
        region: "auto",
        sessionToken: "test-session-token",
      }),
    ).not.toThrow();
  });

  test("its shape matches the WritableObjectStore port", () => {
    const store: WritableObjectStore = s3CompatibleStore(CONFIG);
    expect(typeof store.fetch).toBe("function");
    expect(typeof store.remove).toBe("function");
    expect(typeof store.presignGet).toBe("function");
    expect(typeof store.put).toBe("function");
  });
});
