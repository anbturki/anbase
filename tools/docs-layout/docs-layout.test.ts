import { expect, test } from "bun:test";
import {
  PACKAGE_DOCS_DIR,
  PACKAGE_DOCS_FILES,
} from "../../docs/mcp-server/src/package-docs";
import { SERVER_INFO } from "../../docs/mcp-server/src/server-info";
import { DOCS_SERVER_NAME } from "../../packages/cli/src/mcp/docs-server";
import { PACKAGE_DOCS_LAYOUT } from "../../packages/cli/src/mcp/package-docs-layout";

// The CLI cannot import the docs server (a package boundary), so the two copies meet here.
test("the docs layout the CLI's MCP resource reads is the one the package build writes", () => {
  expect(PACKAGE_DOCS_LAYOUT).toEqual({
    dir: PACKAGE_DOCS_DIR,
    index: PACKAGE_DOCS_FILES.llms,
  });
});

test("the docs server the CLI's MCP resource names is the one the docs server reports", () => {
  expect(DOCS_SERVER_NAME).toBe(SERVER_INFO.name);
});
