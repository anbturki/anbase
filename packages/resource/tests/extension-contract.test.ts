import { describe, expect, test } from "bun:test";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import type {
  ResourceCreateInput,
  ResourceExtensions,
  ResourceIdInput,
  ResourceListInput,
  ResourceUpdateInput,
} from "../src/extension-points";
import type { ResourcePage, ResourceRepository } from "../src/repository-port";
import { createResourceService } from "../src/service";
import {
  type MemoryNote,
  memoryNotes,
  type NoteCreate,
  type NoteUpdate,
} from "./support/memory-repository";

type Extensions = ResourceExtensions<MemoryNote, NoteCreate, NoteUpdate>;
type Repository = ResourceRepository<MemoryNote, NoteCreate, NoteUpdate>;

const SCOPE = { scopeId: "acct_1" };
const ROW: MemoryNote = { id: "n1", scopeId: "acct_1", title: "a", body: null };
const PAGE: ResourcePage<MemoryNote> = {
  items: [ROW],
  hasMore: false,
  nextCursor: null,
};

function unused(): Promise<never> {
  return Promise.reject(new Error("not under test"));
}

const NO_REPOSITORY: Repository = {
  list: unused,
  get: unused,
  create: unused,
  update: unused,
  delete: unused,
};

// The service unpacks each input into repository arguments, so the fakes
// map those back to the subject's own input objects, which the cases compare.
function pick<Input>(
  isReplacement: boolean,
  input: Input,
  replacement: Input,
): Input {
  return isReplacement ? replacement : input;
}

function extensionsFor<Input, Result>(
  points: { before: string; after: string; override: string },
  parts: ContractParts<Input, Result>,
): Extensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      [points.before]: parts.before,
      [points.after]: parts.after,
      onError: parts.onError,
    },
    overrides: { [points.override]: parts.override },
    plugins: plugin
      ? [
          {
            id: plugin.id,
            hooks: { [points.before]: plugin.before },
            overrides: { [points.override]: plugin.override },
          },
        ]
      : [],
  };
}

const LIST_INPUT: ResourceListInput = { scope: SCOPE, query: { limit: 1 } };
const LIST_REPLACEMENT: ResourceListInput = {
  scope: SCOPE,
  query: { limit: 2 },
};
const list: ContractSubject<ResourceListInput, ResourcePage<MemoryNote>> = {
  op: "list",
  points: { before: "beforeList", after: "afterList", override: "list" },
  input: LIST_INPUT,
  replacement: LIST_REPLACEMENT,
  result: PAGE,
  extend(operation, parts) {
    const repository: Repository = {
      ...NO_REPOSITORY,
      list: (_scope, query) =>
        operation(
          pick(query === LIST_REPLACEMENT.query, LIST_INPUT, LIST_REPLACEMENT),
        ),
    };
    const service = createResourceService(
      repository,
      { name: "note" },
      extensionsFor(
        { before: "beforeList", after: "afterList", override: "list" },
        parts,
      ),
    );
    return (input) => service.list(input.scope, input.query);
  },
};

const GET_INPUT: ResourceIdInput<string> = { scope: SCOPE, id: "n1" };
const GET_REPLACEMENT: ResourceIdInput<string> = { scope: SCOPE, id: "n2" };
const get: ContractSubject<ResourceIdInput<string>, MemoryNote> = {
  op: "get",
  points: { before: "beforeGet", after: "afterGet", override: "get" },
  input: GET_INPUT,
  replacement: GET_REPLACEMENT,
  result: ROW,
  extend(operation, parts) {
    const repository: Repository = {
      ...NO_REPOSITORY,
      get: (_scope, id) =>
        operation(pick(id === GET_REPLACEMENT.id, GET_INPUT, GET_REPLACEMENT)),
    };
    const service = createResourceService(
      repository,
      { name: "note" },
      extensionsFor(
        { before: "beforeGet", after: "afterGet", override: "get" },
        parts,
      ),
    );
    return (input) => service.get(input.scope, input.id);
  },
};

const CREATE_INPUT: ResourceCreateInput<NoteCreate> = {
  scope: SCOPE,
  input: { title: "a" },
};
const CREATE_REPLACEMENT: ResourceCreateInput<NoteCreate> = {
  scope: SCOPE,
  input: { title: "b" },
};
const create: ContractSubject<ResourceCreateInput<NoteCreate>, MemoryNote> = {
  op: "create",
  points: { before: "beforeCreate", after: "afterCreate", override: "create" },
  input: CREATE_INPUT,
  replacement: CREATE_REPLACEMENT,
  result: ROW,
  extend(operation, parts) {
    const repository: Repository = {
      ...NO_REPOSITORY,
      create: (_scope, body) =>
        operation(
          pick(
            body === CREATE_REPLACEMENT.input,
            CREATE_INPUT,
            CREATE_REPLACEMENT,
          ),
        ),
    };
    const service = createResourceService(
      repository,
      { name: "note" },
      extensionsFor(
        { before: "beforeCreate", after: "afterCreate", override: "create" },
        parts,
      ),
    );
    return (input) => service.create(input.scope, input.input);
  },
};

const UPDATE_INPUT: ResourceUpdateInput<NoteUpdate, string> = {
  scope: SCOPE,
  id: "n1",
  input: { title: "a" },
};
const UPDATE_REPLACEMENT: ResourceUpdateInput<NoteUpdate, string> = {
  scope: SCOPE,
  id: "n2",
  input: { title: "b" },
};
const update: ContractSubject<
  ResourceUpdateInput<NoteUpdate, string>,
  MemoryNote
> = {
  op: "update",
  points: { before: "beforeUpdate", after: "afterUpdate", override: "update" },
  input: UPDATE_INPUT,
  replacement: UPDATE_REPLACEMENT,
  result: ROW,
  extend(operation, parts) {
    const repository: Repository = {
      ...NO_REPOSITORY,
      update: (_scope, id) =>
        operation(
          pick(id === UPDATE_REPLACEMENT.id, UPDATE_INPUT, UPDATE_REPLACEMENT),
        ),
    };
    const service = createResourceService(
      repository,
      { name: "note" },
      extensionsFor(
        { before: "beforeUpdate", after: "afterUpdate", override: "update" },
        parts,
      ),
    );
    return (input) => service.update(input.scope, input.id, input.input);
  },
};

const DELETE_INPUT: ResourceIdInput<string> = { scope: SCOPE, id: "n1" };
const DELETE_REPLACEMENT: ResourceIdInput<string> = { scope: SCOPE, id: "n2" };
const remove: ContractSubject<ResourceIdInput<string>, void> = {
  op: "delete",
  points: { before: "beforeDelete", after: "afterDelete", override: "delete" },
  input: DELETE_INPUT,
  replacement: DELETE_REPLACEMENT,
  result: undefined,
  extend(operation, parts) {
    const repository: Repository = {
      ...NO_REPOSITORY,
      delete: async (_scope, id) => {
        await operation(
          pick(id === DELETE_REPLACEMENT.id, DELETE_INPUT, DELETE_REPLACEMENT),
        );
        return true;
      },
    };
    const service = createResourceService(
      repository,
      { name: "note" },
      extensionsFor(
        { before: "beforeDelete", after: "afterDelete", override: "delete" },
        parts,
      ),
    );
    return (input) => service.delete(input.scope, input.id);
  },
};

describe("@anbase/resource extension contract: list (beforeList, afterList, onError, list)", () => {
  for (const contractCase of extensionContractCases(list)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/resource extension contract: get (beforeGet, afterGet, onError, get)", () => {
  for (const contractCase of extensionContractCases(get)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/resource extension contract: create (beforeCreate, afterCreate, onError, create)", () => {
  for (const contractCase of extensionContractCases(create)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/resource extension contract: update (beforeUpdate, afterUpdate, onError, update)", () => {
  for (const contractCase of extensionContractCases(update)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/resource extension contract: delete (beforeDelete, afterDelete, onError, delete)", () => {
  for (const contractCase of extensionContractCases(remove)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("unknown extension keys", () => {
  test("a hook point the service does not have is refused at construction", () => {
    const hooks = { beforeList: undefined, beforeSave: () => undefined };
    expect(() =>
      createResourceService(memoryNotes(), { name: "note" }, { hooks }),
    ).toThrow("names beforeSave");
  });
});
