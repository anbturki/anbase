import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDocPages } from "../src/docs-store";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-docs-store-"));
  mkdirSync(join(dir, "packages"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writePage(frontMatter: string): void {
  writeFileSync(
    join(dir, "packages", "thing.mdx"),
    `---\n${frontMatter}\n---\n\n## Overview\n\nBody.\n`,
  );
}

const MISSING_KIND = /missing or invalid "kind"/;

describe("loadDocPages front matter", () => {
  test("reads kind, title and description from a mapping", async () => {
    writePage("title: 'Thing'\ndescription: 'A thing'\nkind: package");
    const [page] = await loadDocPages(dir, "checkout");
    expect(page).toMatchObject({
      id: "thing",
      area: "packages",
      kind: "package",
      title: "Thing",
      description: "A thing",
      content: "## Overview\n\nBody.",
    });
  });

  test("a scalar is not front matter", async () => {
    writePage("just text");
    await expect(loadDocPages(dir, "checkout")).rejects.toThrow(MISSING_KIND);
  });

  test("a sequence is not front matter", async () => {
    writePage("- kind\n- package");
    await expect(loadDocPages(dir, "checkout")).rejects.toThrow(MISSING_KIND);
  });

  test("invalid YAML fails loudly", async () => {
    writePage("kind: [package");
    await expect(loadDocPages(dir, "checkout")).rejects.toThrow();
  });

  test("a __proto__ key supplies nothing and touches no prototype", async () => {
    writePage("__proto__:\n  kind: package");
    await expect(loadDocPages(dir, "checkout")).rejects.toThrow(MISSING_KIND);
    expect(Object.hasOwn(Object.prototype, "kind")).toBe(false);
  });
});
