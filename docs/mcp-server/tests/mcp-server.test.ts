import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Client,
  ResourceNotFoundError,
} from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { loadDocPages, PACKAGE_PAGE_KIND } from "../src/docs-store";
import { MODERN_REVISION, modernClient } from "./support/modern-client";

const CONTENT_DIR = `${import.meta.dir}/../../site/content/docs`;

type TextContent = { type: "text"; text: string };

function textOf(result: Record<string, unknown>): unknown {
  const content = result.content as TextContent[] | undefined;
  return JSON.parse(content?.[0]?.text ?? "{}");
}

let client: Client;
let emptyProject: string;

beforeAll(async () => {
  // An empty project, so the checkout serves every page whatever this repo's
  // own node_modules holds.
  emptyProject = mkdtempSync(join(tmpdir(), "anbase-docs-empty-"));
  const transport = new StdioClientTransport({
    command: "bun",
    args: [`${import.meta.dir}/../src/server.ts`],
    env: { ...process.env, ANBASE_DOCS_PROJECT_DIR: emptyProject },
  });
  client = modernClient("mcp-server-test-client");
  await client.connect(transport);
});

afterAll(async () => {
  await client.close();
  rmSync(emptyProject, { recursive: true, force: true });
});

describe("docs-mcp server", () => {
  test("speaks MCP 2026-07-28", () => {
    expect(client.getProtocolEra()).toBe("modern");
    expect(client.getNegotiatedProtocolVersion()).toBe(MODERN_REVISION);
  });

  test("registers exactly the six documented tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "get_package_docs",
      "get_registry_item",
      "get_section",
      "list_packages",
      "list_registry_items",
      "search_docs",
    ]);
  });

  test("list_packages returns every generated package, not the site index", async () => {
    const result = await client.callTool({
      name: "list_packages",
      arguments: {},
    });
    const payload = textOf(result) as {
      packages: { name: string }[];
    };

    // Derived from the actual generated docs, not a hardcoded literal - a
    // literal count here has already drifted once (task-40) the moment a
    // package was added or removed without updating this test by hand.
    const generatedPages = await loadDocPages(CONTENT_DIR, "checkout");
    const expectedPackageCount = generatedPages.filter(
      (page) => page.kind === PACKAGE_PAGE_KIND,
    ).length;

    expect(payload.packages).toHaveLength(expectedPackageCount);
    expect(payload.packages.map((p) => p.name)).toContain("@anbase/elysia");
    expect(payload.packages.map((p) => p.name)).toContain("@anbase/cli");
    expect(payload.packages.map((p) => p.name)).not.toContain("anbase");
  });

  test("search_docs surfaces the package a query names", async () => {
    const result = await client.callTool({
      name: "search_docs",
      arguments: { query: "rate limit" },
    });
    const payload = textOf(result) as {
      results: { package: string }[];
    };
    expect(payload.results.map((r) => r.package)).toContain(
      "@anbase/rate-limit",
    );
  });

  test("get_package_docs returns real generated content, not a placeholder", async () => {
    const result = await client.callTool({
      name: "get_package_docs",
      arguments: { name: "elysia" },
    });
    const payload = textOf(result) as { found: boolean; content?: string };
    expect(payload.found).toBe(true);
    expect(payload.content).toContain("What it exports");
  });

  test("get_package_docs reports not-found for an unknown package, not a thrown error", async () => {
    const result = await client.callTool({
      name: "get_package_docs",
      arguments: { name: "does-not-exist" },
    });
    const payload = textOf(result) as { found: boolean };
    expect(payload.found).toBe(false);
  });
});

type Hit = {
  sectionId: string;
  package: string;
  section: string;
  offset: number;
  version: string | null;
  source: string;
};

const search = async (args: Record<string, unknown>): Promise<Hit[]> => {
  const result = await client.callTool({
    name: "search_docs",
    arguments: args,
  });
  return (textOf(result) as { results: Hit[] }).results;
};

describe("docs-mcp sections", () => {
  test("a ### section is its own search result, titled with its parent", async () => {
    const hits = await search({ query: "token budget", package: "cli" });
    const hit = hits.find((h) => h.section.endsWith("> Token budget"));

    expect(hit).toMatchObject({
      package: "@anbase/cli",
      section: "Machine contract (`--json`) > Token budget",
      source: "checkout",
    });
    expect(typeof hit?.version).toBe("string");
  });

  test("get_section reads a hit whole, and its offset opens the page there", async () => {
    const [hit] = await search({ query: "token budget", package: "cli" });
    if (hit === undefined) throw new Error("no hit");

    const section = textOf(
      await client.callTool({
        name: "get_section",
        arguments: { sectionId: hit.sectionId },
      }),
    ) as { found: boolean; content: string; pageOffset: number };
    expect(section.found).toBe(true);
    expect(section.pageOffset).toBe(hit.offset);

    const page = textOf(
      await client.callTool({
        name: "get_package_docs",
        arguments: { name: "cli", offset: hit.offset },
      }),
    ) as { content: string };
    expect(page.content.startsWith("### Token budget")).toBe(true);
  });

  test("get_section reports an unknown id as not found", async () => {
    const result = textOf(
      await client.callTool({
        name: "get_section",
        arguments: { sectionId: "cli#does-not-exist" },
      }),
    ) as { found: boolean };
    expect(result.found).toBe(false);
  });

  test("search_docs limits results to the package asked for", async () => {
    const hits = await search({ query: "options", package: "@anbase/cache" });
    expect(hits.length).toBeGreaterThan(0);
    expect(new Set(hits.map((h) => h.package))).toEqual(
      new Set(["@anbase/cache"]),
    );
  });
});

describe("docs-mcp installed versions", () => {
  let project: string;

  beforeAll(async () => {
    project = mkdtempSync(join(tmpdir(), "anbase-docs-project-"));
    const dir = join(project, "node_modules", "@anbase", "elysia");
    await Bun.write(
      join(dir, "package.json"),
      JSON.stringify({ name: "@anbase/elysia", version: "0.0.1-installed" }),
    );
    await Bun.write(
      join(dir, "dist", "docs", "index.md"),
      "---\ntitle: '@anbase/elysia'\ndescription: installed\nkind: package\n---\n\n# @anbase/elysia\n\n## Installed only\n\nzebracornGuard(port)\n",
    );
  });

  afterAll(() => {
    rmSync(project, { recursive: true, force: true });
  });

  test("projectDir serves the docs of the version that project installed", async () => {
    const hits = await search({ query: "zebracornGuard", projectDir: project });
    expect(hits[0]).toMatchObject({
      package: "@anbase/elysia",
      section: "Installed only",
      version: "0.0.1-installed",
      source: "installed",
    });

    expect(await search({ query: "zebracornGuard" })).toEqual([]);
  });

  test("list_packages says which version and source each page has", async () => {
    const payload = textOf(
      await client.callTool({
        name: "list_packages",
        arguments: { projectDir: project },
      }),
    ) as {
      sources: string[];
      packages: { name: string; version: string; source: string }[];
    };
    expect(payload.sources).toEqual(["installed", "checkout"]);
    const elysia = payload.packages.find((p) => p.name === "@anbase/elysia");
    expect(elysia).toMatchObject({
      version: "0.0.1-installed",
      source: "installed",
    });
    const cache = payload.packages.find((p) => p.name === "@anbase/cache");
    expect(cache?.source).toBe("checkout");
  });

  test("a projectDir that is not a directory is an error naming the fix", async () => {
    const result = await client.callTool({
      name: "search_docs",
      arguments: { query: "guard", projectDir: join(project, "missing") },
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("is not a directory");
  });
});

function resourceText(
  contents: readonly ({ text: string } | { blob: string })[],
): string {
  const [first] = contents;
  return first !== undefined && "text" in first ? first.text : "";
}

describe("docs-mcp resources", () => {
  test("lists a resource per page, titled with the version it describes", async () => {
    const { resources } = await client.listResources();
    const elysia = resources.find(
      (r) => r.uri === "anbase-docs://pages/elysia",
    );
    expect(elysia?.mimeType).toBe("text/markdown");
    expect(elysia?.title).toMatch(/^@anbase\/elysia \S+ \(checkout\)$/);
  });

  test("reads a page and a section", async () => {
    const page = await client.readResource({
      uri: "anbase-docs://pages/elysia",
    });
    expect(resourceText(page.contents)).toContain("What it exports");

    const [hit] = await search({ query: "token budget", package: "cli" });
    const key = hit?.sectionId.split("#")[1] ?? "";
    const section = await client.readResource({
      uri: `anbase-docs://pages/cli/sections/${key}`,
    });
    expect(resourceText(section.contents)).toContain("--fields");
  });

  test("an unknown page is the SDK's resource-not-found, not an empty resource", async () => {
    const uri = "anbase-docs://pages/does-not-exist";
    const error = await client.readResource({ uri }).then(
      () => undefined,
      (failure: unknown) => failure,
    );
    expect(error).toBeInstanceOf(ResourceNotFoundError);
    expect(error).toMatchObject({
      uri,
      message: expect.stringMatching(/not found/),
    });
  });
});

describe("docs-mcp settings reach the tools", () => {
  let tuned: Client;

  beforeAll(async () => {
    const transport = new StdioClientTransport({
      command: "bun",
      args: [`${import.meta.dir}/../src/server.ts`],
      env: {
        ...process.env,
        ANBASE_DOCS_PROJECT_DIR: emptyProject,
        ANBASE_DOCS_SECTION_DEPTH: "2",
        ANBASE_DOCS_MAX_RESULTS: "3",
        ANBASE_DOCS_PAGE_CHARS: "100",
        ANBASE_DOCS_SOURCES: "checkout",
      },
    });
    tuned = modernClient("tuned-client");
    await tuned.connect(transport);
  });

  afterAll(async () => {
    await tuned.close();
  });

  test("descriptions and limits are rendered from the resolved settings", async () => {
    const { tools } = await tuned.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    const search = byName.get("search_docs");

    expect(search?.description).toContain("split at ## headings");
    expect(JSON.stringify(search?.inputSchema)).toContain('"maximum":3');
    expect(byName.get("get_section")?.description).toContain(
      "Up to 100 characters",
    );
    expect(byName.get("list_packages")?.description).toContain(
      "in this order: checkout)",
    );
  });

  test("pages come back in the configured size", async () => {
    const page = textOf(
      await tuned.callTool({
        name: "get_package_docs",
        arguments: { name: "cli" },
      }),
    ) as { content: string; nextOffset: number };
    expect(page.content).toHaveLength(100);
    expect(page.nextOffset).toBe(100);
  });
});

describe("docs-mcp server reload", () => {
  let dir: string;
  let reloadClient: Client;

  const page = (title: string) => `---
title: "${title}"
description: a package
kind: package
---

## Overview

body
`;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "anbase-docs-mcp-"));
    await Bun.write(join(dir, "area", "elysia.mdx"), page("@anbase/elysia"));

    const transport = new StdioClientTransport({
      command: "bun",
      args: [`${import.meta.dir}/../src/server.ts`],
      env: {
        ...process.env,
        ANBASE_DOCS_CONTENT_DIR: dir,
        ANBASE_DOCS_PROJECT_DIR: dir,
      },
    });
    reloadClient = modernClient("reload-test-client");
    await reloadClient.connect(transport);
  });

  afterAll(async () => {
    await reloadClient.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const listedPackages = async (): Promise<string[]> => {
    const result = await reloadClient.callTool({
      name: "list_packages",
      arguments: {},
    });
    const payload = textOf(result) as { packages: { name: string }[] };
    return payload.packages.map((p) => p.name).sort();
  };

  test("a page added after boot is served without restarting the process", async () => {
    // The regression this whole reload exists for: a long-lived server told a
    // session an export did not exist days after it landed. Proving it through
    // the real tool surface, not just the source unit, is the point.
    expect(await listedPackages()).toEqual(["@anbase/elysia"]);

    await Bun.write(join(dir, "area", "cache.mdx"), page("@anbase/cache"));

    expect(await listedPackages()).toEqual(["@anbase/cache", "@anbase/elysia"]);
  });

  test("a broken page added after boot does not take the tool down", async () => {
    await Bun.write(
      join(dir, "area", "broken.mdx"),
      page("@anbase/broken").replace("kind: package", "kind: nonsense"),
    );

    // Serves the last good snapshot rather than turning every call into an
    // opaque masked error.
    expect(await listedPackages()).toEqual(["@anbase/cache", "@anbase/elysia"]);

    rmSync(join(dir, "area", "broken.mdx"));
    expect(await listedPackages()).toEqual(["@anbase/cache", "@anbase/elysia"]);
  });
});
