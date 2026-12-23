import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { localDirectoryStore } from "../src/adapters/local-directory";
import type { WritableObjectStore } from "../src/object-store-port";

describe("localDirectoryStore", () => {
  let root: string;
  let store: WritableObjectStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "anbase-storage-"));
    store = localDirectoryStore(root);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("returns null for a key that was never written", async () => {
    expect(await store.fetch("missing.txt")).toBeNull();
  });

  test("round-trips bytes written with put", async () => {
    const bytes = new TextEncoder().encode("hello world");
    await store.put("greeting.txt", bytes, "text/plain");

    const object = await store.fetch("greeting.txt");
    expect(object).not.toBeNull();
    const text = await new Response(object?.stream).text();
    expect(text).toBe("hello world");
  });

  test("serves a byte range", async () => {
    const bytes = new TextEncoder().encode("0123456789");
    await store.put("digits.txt", bytes, "text/plain");

    const object = await store.fetch("digits.txt", { start: 2, end: 5 });
    expect(object).not.toBeNull();
    const text = await new Response(object?.stream).text();
    expect(text).toBe("234");
  });

  test("writes into a nested key, creating parent directories", async () => {
    const bytes = new TextEncoder().encode("nested");
    await store.put("a/b/c.txt", bytes, "text/plain");

    const object = await store.fetch("a/b/c.txt");
    expect(await new Response(object?.stream).text()).toBe("nested");
  });

  test("remove deletes an object and is idempotent for a missing one", async () => {
    await store.put(
      "to-remove.txt",
      new TextEncoder().encode("x"),
      "text/plain",
    );
    await store.remove("to-remove.txt");
    expect(await store.fetch("to-remove.txt")).toBeNull();
    await expect(store.remove("to-remove.txt")).resolves.toBeUndefined();
  });

  test("presignGet always returns null", async () => {
    expect(await store.presignGet("anything.txt", 60)).toBeNull();
  });

  test("rejects a key that tries to escape the root", async () => {
    await expect(store.fetch(`..${sep}outside.txt`)).rejects.toThrow();
  });
});
