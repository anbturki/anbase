import { describe, expect, test } from "bun:test";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import { memoryCache } from "../src/adapters/memory";
import type { CachePort } from "../src/cache-port";
import { extendCachePort } from "../src/extend-cache-port";
import type {
  CacheExtensions,
  CacheGetOrSetInput,
  CacheKeyInput,
  CacheSetInput,
} from "../src/extension-points";

function unused(): Promise<never> {
  return Promise.reject(new Error("not under test"));
}

function fakeCache(overrides: Partial<CachePort>): CachePort {
  return {
    kind: "memory",
    get: unused,
    set: unused,
    has: unused,
    delete: unused,
    getOrSet: unused,
    close: async () => {},
    ...overrides,
  };
}

// The port takes positional arguments, so each fake hands the operation back
// the subject's own input object for the key it was called with.
function byKey<Input extends { readonly key: string }>(
  input: Input,
  replacement: Input,
): (key: string) => Input {
  return (key) => (key === replacement.key ? replacement : input);
}

function pluginsOf<Hooks, Overrides>(
  plugin: { id: string } | undefined,
  hooks: Hooks,
  overrides: Overrides,
) {
  return plugin ? [{ id: plugin.id, hooks, overrides }] : [];
}

const KEY: CacheKeyInput = { key: "user:1" };
const KEY_REPLACEMENT: CacheKeyInput = { key: "user:2" };
const findKey = byKey(KEY, KEY_REPLACEMENT);

const getSubject: ContractSubject<CacheKeyInput, unknown> = {
  op: "get",
  points: { before: "beforeGet", after: "afterGet" },
  input: KEY,
  replacement: KEY_REPLACEMENT,
  result: undefined,
  extend(operation, parts) {
    const cache = extendCachePort(
      fakeCache({
        async get<T>(key: string): Promise<T | undefined> {
          await operation(findKey(key));
          return undefined;
        },
      }),
      {
        hooks: {
          beforeGet: parts.before,
          afterGet: parts.after,
          onError: parts.onError,
        },
        plugins: pluginsOf(
          parts.plugin,
          { beforeGet: parts.plugin?.before },
          {},
        ),
      },
    );
    return (input) => cache.get(input.key);
  },
};

const SET: CacheSetInput = {
  key: "user:1",
  value: { name: "a" },
  ttlMs: 1_000,
};
const SET_REPLACEMENT: CacheSetInput = { ...SET, key: "user:2" };
const findSet = byKey(SET, SET_REPLACEMENT);

const setSubject: ContractSubject<CacheSetInput, void> = {
  op: "set",
  points: { before: "beforeSet", after: "afterSet", override: "set" },
  input: SET,
  replacement: SET_REPLACEMENT,
  result: undefined,
  extend(operation, parts: ContractParts<CacheSetInput, void>) {
    const cache = extendCachePort(
      fakeCache({ set: (key) => operation(findSet(key)) }),
      {
        hooks: {
          beforeSet: parts.before,
          afterSet: parts.after,
          onError: parts.onError,
        },
        overrides: { set: parts.override },
        plugins: pluginsOf(
          parts.plugin,
          { beforeSet: parts.plugin?.before },
          { set: parts.plugin?.override },
        ),
      },
    );
    return (input) => cache.set(input.key, input.value, input.ttlMs);
  },
};

const hasSubject: ContractSubject<CacheKeyInput, boolean> = {
  op: "has",
  points: { before: "beforeHas", after: "afterHas", override: "has" },
  input: KEY,
  replacement: KEY_REPLACEMENT,
  result: true,
  extend(operation, parts) {
    const cache = extendCachePort(
      fakeCache({ has: (key) => operation(findKey(key)) }),
      {
        hooks: {
          beforeHas: parts.before,
          afterHas: parts.after,
          onError: parts.onError,
        },
        overrides: { has: parts.override },
        plugins: pluginsOf(
          parts.plugin,
          { beforeHas: parts.plugin?.before },
          { has: parts.plugin?.override },
        ),
      },
    );
    return (input) => cache.has(input.key);
  },
};

const deleteSubject: ContractSubject<CacheKeyInput, void> = {
  op: "delete",
  points: { before: "beforeDelete", after: "afterDelete", override: "delete" },
  input: KEY,
  replacement: KEY_REPLACEMENT,
  result: undefined,
  extend(operation, parts: ContractParts<CacheKeyInput, void>) {
    const extensions: CacheExtensions = {
      hooks: {
        beforeDelete: parts.before,
        afterDelete: parts.after,
        onError: parts.onError,
      },
      overrides: { delete: parts.override },
      plugins: pluginsOf(
        parts.plugin,
        { beforeDelete: parts.plugin?.before },
        { delete: parts.plugin?.override },
      ),
    };
    const cache = extendCachePort(
      fakeCache({ delete: (key) => operation(findKey(key)) }),
      extensions,
    );
    return (input) => cache.delete(input.key);
  },
};

const GET_OR_SET: CacheGetOrSetInput = { key: "user:1", ttlMs: 1_000 };
const GET_OR_SET_REPLACEMENT: CacheGetOrSetInput = { key: "user:2" };
const findGetOrSet = byKey(GET_OR_SET, GET_OR_SET_REPLACEMENT);
const PRODUCED = { name: "produced" };

const getOrSetSubject: ContractSubject<CacheGetOrSetInput, unknown> = {
  op: "getOrSet",
  points: { before: "beforeGetOrSet", after: "afterGetOrSet" },
  input: GET_OR_SET,
  replacement: GET_OR_SET_REPLACEMENT,
  result: PRODUCED,
  extend(operation, parts) {
    const cache = extendCachePort(
      fakeCache({
        async getOrSet<T>(
          key: string,
          _ttlMs: number | undefined,
          produce: () => Promise<T>,
        ): Promise<T> {
          await operation(findGetOrSet(key));
          return produce();
        },
      }),
      {
        hooks: {
          beforeGetOrSet: parts.before,
          afterGetOrSet: parts.after,
          onError: parts.onError,
        },
        plugins: pluginsOf(
          parts.plugin,
          { beforeGetOrSet: parts.plugin?.before },
          {},
        ),
      },
    );
    return (input) =>
      cache.getOrSet(input.key, input.ttlMs, async () => PRODUCED);
  },
};

describe("@anbase/cache extension contract: get (beforeGet, afterGet, onError)", () => {
  for (const contractCase of extensionContractCases(getSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/cache extension contract: set (beforeSet, afterSet, onError, set)", () => {
  for (const contractCase of extensionContractCases(setSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/cache extension contract: has (beforeHas, afterHas, onError, has)", () => {
  for (const contractCase of extensionContractCases(hasSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/cache extension contract: delete (beforeDelete, afterDelete, onError, delete)", () => {
  for (const contractCase of extensionContractCases(deleteSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/cache extension contract: getOrSet (beforeGetOrSet, afterGetOrSet, onError)", () => {
  for (const contractCase of extensionContractCases(getOrSetSubject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("extendCachePort over the memory cache", () => {
  test("returns the port itself when nothing is added", () => {
    const cache = memoryCache();
    expect(extendCachePort(cache, {})).toBe(cache);
  });

  test("afterGet tells hits from misses, and a beforeGet key change is what is read", async () => {
    const reads: string[] = [];
    const inner = memoryCache();
    await inner.set("region-a:user:1", "Ada");
    const cache = extendCachePort(inner, {
      hooks: {
        beforeGet: (input) => ({ key: `region-a:${input.key}` }),
        afterGet: (value, event) => {
          reads.push(
            `${event.input.key}:${value === undefined ? "miss" : "hit"}`,
          );
        },
      },
    });
    expect(await cache.get<string>("user:1")).toBe("Ada");
    expect(await cache.get<string>("user:2")).toBeUndefined();
    expect(reads).toEqual(["region-a:user:1:hit", "region-a:user:2:miss"]);
  });

  test("getOrSet keeps the stampede guard: concurrent calls produce once", async () => {
    let produced = 0;
    const cache = extendCachePort(memoryCache(), {
      hooks: { beforeGetOrSet: () => {} },
    });
    const produce = async () => {
      produced += 1;
      await Bun.sleep(5);
      return "value";
    };
    const values = await Promise.all([
      cache.getOrSet("k", undefined, produce),
      cache.getOrSet("k", undefined, produce),
    ]);
    expect(values).toEqual(["value", "value"]);
    expect(produced).toBe(1);
  });
});
