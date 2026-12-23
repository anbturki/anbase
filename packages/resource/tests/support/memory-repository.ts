import type {
  ResourcePage,
  ResourceRepository,
  ResourceScope,
} from "../../src/repository-port";

export interface MemoryNote {
  id: string;
  scopeId: string | null;
  title: string;
  body: string | null;
}

export interface NoteCreate {
  title: string;
  body?: string | null;
}

export type NoteUpdate = Partial<NoteCreate>;

/** A repository fake with the drizzle adapter's scope rule, for service and route tests. */
export function memoryNotes(): ResourceRepository<
  MemoryNote,
  NoteCreate,
  NoteUpdate
> & { readonly rows: MemoryNote[] } {
  const rows: MemoryNote[] = [];
  const inScope = (scope: ResourceScope, id: string) =>
    rows.find((row) => row.id === id && row.scopeId === scope.scopeId);
  return {
    rows,
    async list(scope): Promise<ResourcePage<MemoryNote>> {
      const items = rows.filter((row) => row.scopeId === scope.scopeId);
      return { items, hasMore: false, nextCursor: null };
    },
    async get(scope, id) {
      return inScope(scope, id) ?? null;
    },
    async create(scope, input) {
      const row = {
        id: crypto.randomUUID(),
        scopeId: scope.scopeId,
        title: input.title,
        body: input.body ?? null,
      };
      rows.push(row);
      return row;
    },
    async update(scope, id, input) {
      const row = inScope(scope, id);
      if (row === undefined) return null;
      Object.assign(row, input);
      return row;
    },
    async delete(scope, id) {
      const row = inScope(scope, id);
      if (row === undefined) return false;
      rows.splice(rows.indexOf(row), 1);
      return true;
    },
  };
}
