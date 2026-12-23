import { isValidScope, type WorkspaceManager } from "@anbase/scaffold";
import { z } from "zod";
import type { PackageDocsLayout } from "./package-docs-layout";

const MAX_SERVER_NAME_CHARS = 128;
const PATH_SEPARATOR = "/";
const PATH_SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;
const SEGMENT_RULE =
  "letters, digits, '.', '_' and '-', never '.' or '..' alone";

function isRelativePath(path: string): boolean {
  return path
    .split(PATH_SEPARATOR)
    .every((segment) => PATH_SEGMENT.test(segment));
}

const SERVER_NAME = /^[A-Za-z0-9._-]+$/;

// The name lands in a resource description an agent reads, so it is held to an identifier's characters.
export const docsServerSchema = z
  .string()
  .trim()
  .max(MAX_SERVER_NAME_CHARS)
  .regex(SERVER_NAME, {
    message: `takes an MCP server name of letters, digits, '.', '_' and '-', at most ${MAX_SERVER_NAME_CHARS} characters`,
  });

const layoutSchema = z.strictObject({
  dir: z.string().refine(isRelativePath, {
    message: `takes a path inside the package, '/'-separated segments of ${SEGMENT_RULE}`,
  }),
  index: z.string().regex(PATH_SEGMENT, {
    message: `takes a file name of ${SEGMENT_RULE}`,
  }),
}) satisfies z.ZodType<PackageDocsLayout>;

const scopeDocsSchema = z.strictObject({
  layout: layoutSchema.optional(),
  server: docsServerSchema.optional(),
});

// Keys checked here, not in the record's key schema: zod reports a bad key only as "Invalid key in record".
export const docsByScopeSchema = z
  .record(z.string(), scopeDocsSchema)
  .superRefine((byScope, ctx) => {
    for (const scope of Object.keys(byScope)) {
      if (isValidScope(scope)) continue;
      ctx.addIssue({
        code: "custom",
        path: [scope],
        message: "takes npm scopes such as @acme as keys",
      });
    }
  });

/** Where one scope's packages keep their docs, and the server that searches them; each field falls back to the shared one. */
export type ScopeDocs = z.infer<typeof scopeDocsSchema>;
export type DocsByScope = Readonly<Record<string, ScopeDocs>>;

export interface ProjectResourceOptions {
  /** Package scopes the docs resource lists. */
  docsScopes: readonly string[];
  /** The docs MCP server the docs resource points at for search, as the client registers it. */
  docsServer: string;
  /** Per-scope overrides of the docs layout and server; every key must be one of `docsScopes`. */
  docsByScope: DocsByScope;
  /** The package manager whose workspaces and installs the docs resource reads. */
  workspaceManager: WorkspaceManager;
}
