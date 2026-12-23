import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { McpServer } from "@anbase/mcp/server";
import { MANIFEST_PATH, readManifest } from "@anbase/scaffold";
import { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import { appliedModulesOf } from "../results/doctor";
import type { ProjectResourceOptions } from "./docs-options";
import {
  PACKAGE_DOCS_LAYOUT,
  type PackageDocsLayout,
} from "./package-docs-layout";
import { projectPackageDocs } from "./project-docs";
import { readingResource } from "./resource-error";
import { MCP_TOOL } from "./tool-names";

/** Every resource the project server serves. */
export const PROJECT_RESOURCE_URI = {
  manifest: "anbase://project/manifest",
  modules: "anbase://project/modules",
  docs: "anbase://project/docs",
} as const;

/** The name each resource is registered under. */
export const PROJECT_RESOURCE_NAME = {
  manifest: "anbase-manifest",
  modules: "anbase-modules",
  docs: "anbase-package-docs",
} as const satisfies Record<keyof typeof PROJECT_RESOURCE_URI, string>;

export type { ProjectResourceOptions } from "./docs-options";

export interface ProjectResourceContext {
  projectDir: string;
  /** Already resolved: `createProjectServer` merges them over the server's settings. */
  options: ProjectResourceOptions;
  /** Receives the detail of a read that failed in a way the server did not expect. */
  onUnexpected: (error: unknown, source: string) => void;
}

const JSON_MIME = "application/json";

function noManifest(): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.NOT_A_PROJECT,
    message: `No ${MANIFEST_PATH} in the default project.`,
    hint: `Create one with ${MCP_TOOL.planInit} and ${MCP_TOOL.init}.`,
  });
}

function jsonContents(uri: URL, value: unknown) {
  const text = JSON.stringify(value);
  return { contents: [{ uri: uri.href, mimeType: JSON_MIME, text }] };
}

function packagesOf(scopes: readonly string[]): string {
  return scopes.map((scope) => `${scope}/*`).join(", ");
}

/** One sentence while every scope shares a server, else which server searches which scopes. */
function searchSentence(options: ProjectResourceOptions): string {
  const scopesByServer = new Map<string, string[]>();
  for (const scope of options.docsScopes) {
    const server = options.docsByScope[scope]?.server ?? options.docsServer;
    scopesByServer.set(server, [...(scopesByServer.get(server) ?? []), scope]);
  }
  const entries = [...scopesByServer];
  if (entries.length > 1) {
    const servers = entries.map(
      ([server, scopes]) =>
        `the ${server} MCP server for ${packagesOf(scopes)}`,
    );
    return `To search across packages, use ${servers.join("; ")}.`;
  }
  const server = entries[0]?.[0] ?? options.docsServer;
  return `To search across packages, use the ${server} MCP server.`;
}

function layoutPath(layout: PackageDocsLayout): string {
  return `${layout.dir}/${layout.index}`;
}

/** Names each scope's docs file from the layout it resolves to; anbase's own layout keeps its index.md explanation. */
function layoutSentence(options: ProjectResourceOptions): string {
  const defaultPath = layoutPath(PACKAGE_DOCS_LAYOUT);
  const scopesByPath = new Map<string, string[]>();
  for (const scope of options.docsScopes) {
    const layout = options.docsByScope[scope]?.layout ?? PACKAGE_DOCS_LAYOUT;
    const path = layoutPath(layout);
    scopesByPath.set(path, [...(scopesByPath.get(path) ?? []), scope]);
  }
  const entries = [...scopesByPath];
  const onlyDefault = entries.length === 1 && scopesByPath.has(defaultPath);
  if (onlyDefault) {
    return `docs is the ${PACKAGE_DOCS_LAYOUT.index} (a path relative to the project) of the documentation that exact installed version ships: an index giving each section's line range in the index.md beside it. Read it directly.`;
  }
  const files = entries.map(
    ([path, scopes]) => `${path} inside the package for ${packagesOf(scopes)}`,
  );
  const sentences = [
    `docs is a path relative to the project to the docs index that exact installed version ships: ${files.join("; ")}. Read it directly.`,
  ];
  if (scopesByPath.has(defaultPath)) {
    sentences.push(
      `An ${PACKAGE_DOCS_LAYOUT.index} gives each section's line range in the index.md beside it.`,
    );
  }
  return sentences.join(" ");
}

function docsDescription(options: ProjectResourceOptions): string {
  return [
    `Every ${packagesOf(options.docsScopes)} package the default project's workspaces declare, once per install: { packages: [{ name, version, docs, workspaces }] }.`,
    layoutSentence(options),
    "No version: not installed in any workspace that declares it (run bun install). No docs: that version ships none.",
    searchSentence(options),
  ].join(" ");
}

/**
 * The default project's manifest, its applied modules, and the docs of the
 * packages it installs. A failed read answers a JSON-RPC error whose `data`
 * holds the CLI's stable `code` and a `hint`.
 */
export function registerProjectResources(
  server: McpServer,
  context: ProjectResourceContext,
): void {
  const { projectDir, options, onUnexpected } = context;
  function reading<T>(uri: URL, read: () => Promise<T>): Promise<T> {
    return readingResource(uri.href, read, onUnexpected);
  }

  server.registerResource(
    PROJECT_RESOURCE_NAME.manifest,
    PROJECT_RESOURCE_URI.manifest,
    {
      title: "anbase project manifest",
      description: `The default project's ${MANIFEST_PATH}: applied modules with versions and answers, pins, ejected packages, generated resources and ownership mode. The doctor tool reads it with checks; this is the raw file.`,
      mimeType: JSON_MIME,
    },
    (uri) =>
      reading(uri, async () => {
        const path = join(projectDir, MANIFEST_PATH);
        const text = await readFile(path, "utf8").catch(() => undefined);
        if (text === undefined) throw noManifest();
        return { contents: [{ uri: uri.href, mimeType: JSON_MIME, text }] };
      }),
  );

  server.registerResource(
    PROJECT_RESOURCE_NAME.modules,
    PROJECT_RESOURCE_URI.modules,
    {
      title: "anbase applied modules",
      description: `The default project's applied modules and the version each is recorded at, plus cliVersion, the anbase CLI that last wrote ${MANIFEST_PATH}: { modules: [{ id, version }], cliVersion }. Cheaper than the whole manifest or ${MCP_TOOL.listModules}; ${MCP_TOOL.answerSchema} gives one module's options.`,
      mimeType: JSON_MIME,
    },
    (uri) =>
      reading(uri, async () => {
        const manifest = await readManifest(projectDir);
        if (manifest === null) throw noManifest();
        return jsonContents(uri, {
          modules: appliedModulesOf(manifest),
          cliVersion: manifest.cliVersion,
        });
      }),
  );

  server.registerResource(
    PROJECT_RESOURCE_NAME.docs,
    PROJECT_RESOURCE_URI.docs,
    {
      title: "Docs of the installed anbase packages",
      description: docsDescription(options),
      mimeType: JSON_MIME,
    },
    (uri) =>
      reading(uri, async () =>
        jsonContents(uri, {
          packages: await projectPackageDocs(projectDir, options),
        }),
      ),
  );
}
