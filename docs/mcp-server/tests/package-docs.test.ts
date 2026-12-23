import { describe, expect, test } from "bun:test";
import { readPage } from "../src/docs-store";
import { PACKAGE_DOCS_FILES, renderPackageDocs } from "../src/package-docs";

const SKILL = `---
name: anbase-thing
description: Use when a thing is needed: triggers here.
---

# @anbase/thing

Does things.

## What it exports

- \`thing()\`

### Options

| Option | Default |
|---|---|
| \`size\` | 1 |

## Usage

\`\`\`ts
// ## not a section
thing();
\`\`\`
`;

const INPUT = {
  name: "@anbase/thing",
  version: "1.2.3",
  description: "Does things, it's said.",
  skill: SKILL,
};

const LINE_RANGE_RE = /^- \[(.+)\]\(index\.md\): lines (\d+)-(\d+)$/;

describe("renderPackageDocs", () => {
  test("index.md carries the package version and drops the skill's front matter", () => {
    const files = renderPackageDocs(INPUT);
    const index = files[PACKAGE_DOCS_FILES.index];
    const page = readPage(index, "thing");

    expect(page).toMatchObject({
      kind: "package",
      title: "@anbase/thing",
      description: "Does things, it's said.",
    });
    expect(index).toContain("version: '1.2.3'");
    expect(index).not.toContain("triggers here");
    expect(page.content.startsWith("# @anbase/thing")).toBe(true);
  });

  test("llms.txt lists every section with the index.md lines it spans", () => {
    const files = renderPackageDocs(INPUT);
    const lines = files[PACKAGE_DOCS_FILES.index].split("\n");
    const entries = files[PACKAGE_DOCS_FILES.llms]
      .split("\n")
      .flatMap((line) => {
        const match = LINE_RANGE_RE.exec(line);
        return match ? [match] : [];
      });

    expect(entries.map((match) => match[1])).toEqual([
      "Overview",
      "What it exports",
      "What it exports > Options",
      "Usage",
    ]);
    for (const [, heading, from] of entries.slice(1)) {
      const own = heading?.split(" > ").at(-1) ?? "";
      expect(lines[Number(from) - 1]).toMatch(new RegExp(`^#+ ${own}$`));
    }
  });

  test("llms.txt follows llmstxt.org: an H1, a blockquote summary, H2 file lists", () => {
    const llms = renderPackageDocs(INPUT)[PACKAGE_DOCS_FILES.llms];
    const [title, , summary] = llms.split("\n");

    expect(title).toBe("# @anbase/thing");
    expect(summary).toBe("> Does things, it's said.");
    expect(llms).toContain("## Optional");
    expect(llms).toContain(`(${PACKAGE_DOCS_FILES.llmsFull})`);
  });

  test("llms-full.txt is the reference without front matter", () => {
    const files = renderPackageDocs(INPUT);
    expect(
      files[PACKAGE_DOCS_FILES.llmsFull].startsWith("# @anbase/thing\n"),
    ).toBe(true);
  });
});
