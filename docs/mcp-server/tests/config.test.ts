import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError } from "@anbase/errors";
import { createLogger } from "@anbase/logger";
import { DOCS_DEFAULTS, docsConfigFromEnv } from "../src/config";
import { createDocsCatalog, PROJECT_DIR_ERROR_CODE } from "../src/docs-catalog";
import type { Env } from "../src/sources";

const logger = createLogger({ name: "test", level: "silent" });
const configFor = (env: Env, cwd = "/work/app") =>
  docsConfigFromEnv(env, cwd, logger);

describe("docsConfigFromEnv", () => {
  test("defaults: installed first, then the checkout; ### sections", () => {
    const { catalog, tools } = configFor({});
    expect(catalog.sources.map((source) => source.kind)).toEqual([
      "installed",
      "checkout",
    ]);
    expect(catalog).toMatchObject({
      defaultProjectDir: "/work/app",
      sections: { maxLevel: 3 },
      maxProjects: DOCS_DEFAULTS.maxProjects,
      searchIndex: { kind: "minisearch" },
    });
    expect(tools).toEqual({
      sources: ["installed", "checkout"],
      scope: DOCS_DEFAULTS.scope,
      sectionMaxLevel: DOCS_DEFAULTS.sectionMaxLevel,
      pageChars: DOCS_DEFAULTS.pageChars,
      maxResults: DOCS_DEFAULTS.maxResults,
      snippetRadius: DOCS_DEFAULTS.snippetRadius,
      inputMaxChars: DOCS_DEFAULTS.inputMaxChars,
    });
  });

  test("each variable overrides its default", () => {
    const { catalog, tools } = configFor({
      ANBASE_DOCS_SOURCES: "checkout",
      ANBASE_DOCS_PROJECT_DIR: "/work/other",
      ANBASE_DOCS_SECTION_DEPTH: "2",
      ANBASE_DOCS_MAX_PROJECTS: "1",
      ANBASE_DOCS_SCOPE: "@acme",
      ANBASE_DOCS_PAGE_CHARS: "800",
      ANBASE_DOCS_MAX_RESULTS: "3",
      ANBASE_DOCS_SNIPPET_RADIUS: "50",
      ANBASE_DOCS_INPUT_MAX_CHARS: "64",
    });
    expect(catalog.sources.map((source) => source.kind)).toEqual(["checkout"]);
    expect(catalog).toMatchObject({
      defaultProjectDir: "/work/other",
      sections: { maxLevel: 2 },
      maxProjects: 1,
    });
    expect(tools).toMatchObject({
      scope: "@acme",
      sectionMaxLevel: 2,
      pageChars: 800,
      maxResults: 3,
      snippetRadius: 50,
      inputMaxChars: 64,
    });
  });

  test("the default project is Claude Code's project dir, then the working directory", () => {
    expect(
      configFor({ CLAUDE_PROJECT_DIR: "/work/session" }).catalog
        .defaultProjectDir,
    ).toBe("/work/session");
    expect(
      configFor({
        CLAUDE_PROJECT_DIR: "/work/session",
        ANBASE_DOCS_PROJECT_DIR: "/x",
      }).catalog.defaultProjectDir,
    ).toBe("/x");
  });

  test("an unknown source, search index or scope fails at startup", () => {
    expect(() =>
      configFor({ ANBASE_DOCS_SOURCES: "installed,registry" }),
    ).toThrow();
    expect(() => configFor({ ANBASE_DOCS_SEARCH_INDEX: "lunr" })).toThrow();
    expect(() => configFor({ ANBASE_DOCS_SCOPE: "acme" })).toThrow();
  });
});

describe("createDocsCatalog", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-docs-catalog-"));
    mkdirSync(join(dir, "apps", "backend"), { recursive: true });
    mkdirSync(join(dir, "apps", "client"), { recursive: true });
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const catalogFor = (maxProjects: number) =>
    createDocsCatalog({ ...configFor({}, dir).catalog, maxProjects }, logger);

  test("resolves a relative projectDir against the default project, and reuses it", () => {
    const catalog = catalogFor(2);
    expect(catalog.forProject("apps/backend")).toBe(
      catalog.forProject(join(dir, "apps", "backend")),
    );
  });

  test("drops the least recently used project past maxProjects", () => {
    const catalog = catalogFor(2);
    const root = catalog.forProject();
    const backend = catalog.forProject("apps/backend");
    catalog.forProject();
    catalog.forProject("apps/client");

    expect(catalog.forProject()).toBe(root);
    expect(catalog.forProject("apps/backend")).not.toBe(backend);
  });

  test("a missing projectDir is a client-safe error with a stable code", () => {
    const catalog = catalogFor(2);
    try {
      catalog.forProject("missing");
      throw new Error("expected a refusal");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe(PROJECT_DIR_ERROR_CODE);
      expect((error as AppError).status).toBe(400);
    }
  });
});
