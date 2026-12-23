import { describe, expect, test } from "bun:test";
import { lineAt, splitSections } from "../src/sections";

const PAGE = [
  "Intro text.",
  "",
  "## What it exports",
  "",
  "The exports.",
  "",
  "### Sidebar",
  "",
  "Sidebar props.",
  "",
  "#### Deep detail",
  "",
  "Stays with Sidebar.",
  "",
  "### Field",
  "",
  "Field props.",
  "",
  "## Usage",
  "",
  "```md",
  "## Not a heading",
  "### Nor this",
  "```",
  "",
  "Usage body.",
  "",
].join("\n");

describe("splitSections", () => {
  test("a ### heading is a section of its own, titled with its parent", () => {
    const sections = splitSections("components", PAGE);

    expect(sections.map((section) => section.heading)).toEqual([
      "Overview",
      "What it exports",
      "What it exports > Sidebar",
      "What it exports > Field",
      "Usage",
    ]);
    expect(sections.map((section) => section.id)).toEqual([
      "components#overview",
      "components#what-it-exports",
      "components#what-it-exports.sidebar",
      "components#what-it-exports.field",
      "components#usage",
    ]);
  });

  test("a parent's section holds only its own text, a #### stays in its ### section", () => {
    const [, parent, sidebar] = splitSections("components", PAGE);

    expect(parent?.content).toBe("The exports.");
    expect(sidebar?.content).toBe(
      "Sidebar props.\n\n#### Deep detail\n\nStays with Sidebar.",
    );
  });

  test("headings inside a fenced code block do not split", () => {
    const usage = splitSections("components", PAGE).at(-1);

    expect(usage?.content).toContain("## Not a heading");
    expect(usage?.content).toContain("Usage body.");
  });

  test("offset points at the heading line in the page", () => {
    for (const section of splitSections("components", PAGE).slice(1)) {
      const line = PAGE.slice(section.offset).split("\n")[0] ?? "";
      expect(line.endsWith(section.heading.split(" > ").at(-1) ?? "")).toBe(
        true,
      );
    }
  });

  test("maxLevel 2 keeps ### inside its ## section", () => {
    const headings = splitSections("components", PAGE, { maxLevel: 2 }).map(
      (section) => section.heading,
    );
    expect(headings).toEqual(["Overview", "What it exports", "Usage"]);
  });

  test("a heading straight followed by a sub-heading makes no empty section", () => {
    const sections = splitSections("p", "## Parent\n\n### Child\n\nBody.\n");
    expect(sections.map((section) => section.heading)).toEqual([
      "Parent > Child",
    ]);
  });

  test("repeated headings get distinct ids", () => {
    const sections = splitSections(
      "p",
      "## Gotchas\n\nOne.\n\n## Gotchas\n\nTwo.\n",
    );
    expect(sections.map((section) => section.id)).toEqual([
      "p#gotchas",
      "p#gotchas~2",
    ]);
  });

  test("headings inside an HTML comment do not split", () => {
    const sections = splitSections(
      "p",
      "## Real\n\n<!--\n## Hidden\n-->\n\nBody.\n",
    );
    expect(sections.map((section) => section.heading)).toEqual(["Real"]);
  });

  test("a code-only heading still gets a key", () => {
    const [section] = splitSections("p", "## `--json`\n\nBody.\n");
    expect(section?.key).toBe("json");
    const [symbols] = splitSections("p", "## ***\n\nBody.\n");
    expect(symbols?.key).toBe("section");
  });
});

describe("lineAt", () => {
  test("is 1-based", () => {
    expect(lineAt("a\nb\nc", 0)).toBe(1);
    expect(lineAt("a\nb\nc", 2)).toBe(2);
    expect(lineAt("a\nb\nc", 4)).toBe(3);
  });
});
