import { describe, expect, test } from "bun:test";
import { createQueryKeyFactory } from "../src/query-keys";

describe("createQueryKeyFactory", () => {
  test("builds an all key from the scope", () => {
    const keys = createQueryKeyFactory("users");

    expect(keys.all).toEqual(["users"]);
  });

  test("builds a list key with optional filters", () => {
    const keys = createQueryKeyFactory("users");

    expect(keys.list()).toEqual(["users", "list", undefined]);
    expect(keys.list({ page: 2 })).toEqual(["users", "list", { page: 2 }]);
  });

  test("builds a detail key from an id", () => {
    const keys = createQueryKeyFactory("users");

    expect(keys.detail("user-1")).toEqual(["users", "detail", "user-1"]);
    expect(keys.detail(42)).toEqual(["users", "detail", 42]);
  });

  test("scopes keys independently per factory", () => {
    const users = createQueryKeyFactory("users");
    const posts = createQueryKeyFactory("posts");

    expect(users.all).not.toEqual(posts.all);
  });
});
