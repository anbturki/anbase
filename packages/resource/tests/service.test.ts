import { describe, expect, test } from "bun:test";
import { ConflictError, NotFoundError } from "@anbase/errors";
import {
  anbaseResourceErrors,
  ResourceConfigError,
  ResourceConflictError,
  type ResourceErrorPort,
} from "../src/errors";
import { createResourceService } from "../src/service";
import { memoryNotes } from "./support/memory-repository";

const SCOPE = { scopeId: "acct_1" };
const OTHER = { scopeId: "acct_2" };

describe("createResourceService", () => {
  test("a missing or other-scope row is a 404 with the resource's own code", async () => {
    const repository = memoryNotes();
    const service = createResourceService(repository, { name: "blog_post" });
    const row = await service.create(SCOPE, { title: "a" });
    for (const call of [
      () => service.get(OTHER, row.id),
      () => service.update(OTHER, row.id, { title: "b" }),
      () => service.delete(OTHER, row.id),
    ]) {
      const error = await call().catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(NotFoundError);
      expect(error).toMatchObject({
        code: "blog_post_not_found",
        status: 404,
        message: "No blog_post with that id.",
      });
    }
    expect(repository.rows).toHaveLength(1);
  });

  test("reads, updates and deletes within the scope", async () => {
    const service = createResourceService(memoryNotes(), { name: "note" });
    const row = await service.create(SCOPE, { title: "a" });
    expect(await service.get(SCOPE, row.id)).toEqual(row);
    expect((await service.update(SCOPE, row.id, { title: "b" })).title).toBe(
      "b",
    );
    expect((await service.list(SCOPE, {})).items).toHaveLength(1);
    await service.delete(SCOPE, row.id);
    expect((await service.list(SCOPE, {})).items).toEqual([]);
  });

  test("a custom error port replaces the 404", async () => {
    class Missing extends Error {}
    const errors: ResourceErrorPort = {
      notFound: (resource) => new Missing(resource),
      conflict: (resource) => new Missing(resource),
    };
    const service = createResourceService(memoryNotes(), {
      name: "note",
      errors,
    });
    await expect(service.get(SCOPE, "nope")).rejects.toEqual(
      new Missing("note"),
    );
    expect(anbaseResourceErrors.notFound("note")).toBeInstanceOf(NotFoundError);
  });

  test("hooks see the scope and can rewrite the input; overrides wrap the call", async () => {
    const seen: string[] = [];
    const service = createResourceService(
      memoryNotes(),
      { name: "note" },
      {
        hooks: {
          beforeCreate: (call) => ({
            ...call,
            input: { ...call.input, title: call.input.title.trim() },
          }),
          afterCreate: (row, event) => {
            seen.push(
              `${event.resource}:${event.input.scope.scopeId}:${row.title}`,
            );
          },
        },
        overrides: {
          get: async (call, next) => {
            seen.push(`get:${call.id === "" ? "empty" : "id"}`);
            return next(call);
          },
        },
      },
    );
    const row = await service.create(SCOPE, { title: "  padded  " });
    await service.get(SCOPE, row.id);
    expect(row.title).toBe("padded");
    expect(seen).toEqual(["note:acct_1:padded", "get:id"]);
  });

  test("a repository's ResourceConflictError is a 409 with the resource's code", async () => {
    const repository = memoryNotes();
    const service = createResourceService(
      {
        ...repository,
        create: () => Promise.reject(new ResourceConflictError("note")),
        update: () => Promise.reject(new ResourceConflictError("note")),
      },
      { name: "note" },
    );
    for (const call of [
      () => service.create(SCOPE, { title: "a" }),
      () => service.update(SCOPE, "n1", { title: "a" }),
    ]) {
      const error = await call().catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(ConflictError);
      expect(error).toMatchObject({ status: 409, code: "note_conflict" });
    }
  });

  test("refuses a name that is not snake_case", () => {
    expect(() =>
      createResourceService(memoryNotes(), { name: "BlogPost" }),
    ).toThrow(ResourceConfigError);
  });
});
