import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import { localDirectoryStore } from "../src/adapters/local-directory";
import { extendObjectStore } from "../src/extend-object-store";
import type {
  StorageExtensions,
  StorageFetchInput,
  StoragePresignGetInput,
  StoragePutInput,
  StorageRemoveInput,
} from "../src/extension-points";
import type {
  StoredObject,
  WritableObjectStore,
} from "../src/object-store-port";

function unused(): Promise<never> {
  return Promise.reject(new Error("not under test"));
}

function fakeStore(
  overrides: Partial<WritableObjectStore>,
): WritableObjectStore {
  return {
    kind: "local-directory",
    fetch: unused,
    put: unused,
    remove: unused,
    presignGet: unused,
    ...overrides,
  };
}

// The store takes positional arguments, so each fake hands the operation
// back the subject's own input object for the key it was called with.
function byKey<Input extends { readonly key: string }>(
  input: Input,
  replacement: Input,
): (key: string) => Input {
  return (key) => (key === replacement.key ? replacement : input);
}

function plugins<Hooks, Overrides>(
  plugin: { id: string } | undefined,
  hooks: Hooks,
  overrides: Overrides,
) {
  return plugin ? [{ id: plugin.id, hooks, overrides }] : [];
}

const FETCH: StorageFetchInput = { key: "a.png" };
const FETCH_REPLACEMENT: StorageFetchInput = { key: "b.png" };
const STORED: StoredObject = {
  stream: new Blob(["x"]).stream(),
  contentType: "image/png",
};

const fetchSubject: ContractSubject<StorageFetchInput, StoredObject | null> = {
  op: "fetch",
  points: { before: "beforeFetch", after: "afterFetch", override: "fetch" },
  input: FETCH,
  replacement: FETCH_REPLACEMENT,
  result: STORED,
  extend(operation, parts) {
    const find = byKey(FETCH, FETCH_REPLACEMENT);
    const extensions: StorageExtensions = {
      hooks: {
        beforeFetch: parts.before,
        afterFetch: parts.after,
        onError: parts.onError,
      },
      overrides: { fetch: parts.override },
      plugins: plugins(
        parts.plugin,
        { beforeFetch: parts.plugin?.before },
        { fetch: parts.plugin?.override },
      ),
    };
    const store = extendObjectStore(
      fakeStore({ fetch: (key) => operation(find(key)) }),
      extensions,
    );
    return (call) => store.fetch(call.key, call.range);
  },
};

const PUT: StoragePutInput = {
  key: "a.png",
  bytes: new Uint8Array([1]),
  contentType: "image/png",
};
const PUT_REPLACEMENT: StoragePutInput = { ...PUT, key: "b.png" };

const putSubject: ContractSubject<StoragePutInput, void> = {
  op: "put",
  points: { before: "beforePut", after: "afterPut", override: "put" },
  input: PUT,
  replacement: PUT_REPLACEMENT,
  result: undefined,
  extend(operation, parts: ContractParts<StoragePutInput, void>) {
    const find = byKey(PUT, PUT_REPLACEMENT);
    const store = extendObjectStore(
      fakeStore({ put: (key) => operation(find(key)) }),
      {
        hooks: {
          beforePut: parts.before,
          afterPut: parts.after,
          onError: parts.onError,
        },
        overrides: { put: parts.override },
        plugins: plugins(
          parts.plugin,
          { beforePut: parts.plugin?.before },
          { put: parts.plugin?.override },
        ),
      },
    );
    return (call) => store.put(call.key, call.bytes, call.contentType);
  },
};

const REMOVE: StorageRemoveInput = { key: "a.png" };
const REMOVE_REPLACEMENT: StorageRemoveInput = { key: "b.png" };

const removeSubject: ContractSubject<StorageRemoveInput, void> = {
  op: "remove",
  points: { before: "beforeRemove", after: "afterRemove", override: "remove" },
  input: REMOVE,
  replacement: REMOVE_REPLACEMENT,
  result: undefined,
  extend(operation, parts) {
    const find = byKey(REMOVE, REMOVE_REPLACEMENT);
    const store = extendObjectStore(
      fakeStore({ remove: (key) => operation(find(key)) }),
      {
        hooks: {
          beforeRemove: parts.before,
          afterRemove: parts.after,
          onError: parts.onError,
        },
        overrides: { remove: parts.override },
        plugins: plugins(
          parts.plugin,
          { beforeRemove: parts.plugin?.before },
          { remove: parts.plugin?.override },
        ),
      },
    );
    return (call) => store.remove(call.key);
  },
};

const PRESIGN: StoragePresignGetInput = { key: "a.png", expiresInSeconds: 60 };
const PRESIGN_REPLACEMENT: StoragePresignGetInput = {
  ...PRESIGN,
  key: "b.png",
};

const presignSubject: ContractSubject<StoragePresignGetInput, string | null> = {
  op: "presignGet",
  points: {
    before: "beforePresignGet",
    after: "afterPresignGet",
    override: "presignGet",
  },
  input: PRESIGN,
  replacement: PRESIGN_REPLACEMENT,
  result: "https://bucket.example.com/a.png?X-Amz-Signature=x",
  extend(operation, parts) {
    const find = byKey(PRESIGN, PRESIGN_REPLACEMENT);
    const store = extendObjectStore(
      fakeStore({ presignGet: (key) => operation(find(key)) }),
      {
        hooks: {
          beforePresignGet: parts.before,
          afterPresignGet: parts.after,
          onError: parts.onError,
        },
        overrides: { presignGet: parts.override },
        plugins: plugins(
          parts.plugin,
          { beforePresignGet: parts.plugin?.before },
          { presignGet: parts.plugin?.override },
        ),
      },
    );
    return (call) => store.presignGet(call.key, call.expiresInSeconds);
  },
};

describe("@anbase/storage extension contract: fetch (beforeFetch, afterFetch, onError, fetch)", () => {
  for (const contractCase of extensionContractCases(fetchSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/storage extension contract: put (beforePut, afterPut, onError, put)", () => {
  for (const contractCase of extensionContractCases(putSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/storage extension contract: remove (beforeRemove, afterRemove, onError, remove)", () => {
  for (const contractCase of extensionContractCases(removeSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/storage extension contract: presignGet (beforePresignGet, afterPresignGet, onError, presignGet)", () => {
  for (const contractCase of extensionContractCases(presignSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("extendObjectStore over a real store", () => {
  const root = mkdtempSync(join(tmpdir(), "anbase-storage-extend-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test("returns the store itself when nothing is added", () => {
    const store = localDirectoryStore(root);
    expect(extendObjectStore(store, {})).toBe(store);
  });

  test("a key a beforePut hook returns is still checked by the adapter", async () => {
    const written: string[] = [];
    const store = extendObjectStore(localDirectoryStore(root), {
      hooks: {
        beforePut: (call) => ({ ...call, key: `../${call.key}` }),
        afterPut: (_result, event) => {
          written.push(event.input.key);
        },
      },
    });
    const error = await store
      .put("a.txt", new Uint8Array([1]), "text/plain")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain("key escapes rootDir");
    expect(written).toEqual([]);
  });

  test("a beforePut hook can refuse a content type", async () => {
    const store = extendObjectStore(localDirectoryStore(root), {
      hooks: {
        beforePut: (call) => {
          if (!call.contentType.startsWith("image/")) {
            throw new Error("only images");
          }
        },
      },
    });
    await expect(
      store.put("a.txt", new Uint8Array([1]), "text/plain"),
    ).rejects.toThrow("only images");
    expect(await store.fetch("a.txt")).toBeNull();
  });
});
