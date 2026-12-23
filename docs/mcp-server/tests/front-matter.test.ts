import { describe, expect, test } from "bun:test";
import { splitFrontMatter } from "../src/front-matter";

describe("splitFrontMatter", () => {
  test("splits a block and drops the line break after the closing delimiter", () => {
    expect(splitFrontMatter("---\ntitle: 'A'\n---\n# Body\n")).toEqual({
      matter: "\ntitle: 'A'",
      body: "# Body\n",
    });
  });

  test("keeps a blank line after the block in the body", () => {
    expect(splitFrontMatter("---\na: 1\n---\n\nBody").body).toBe("\nBody");
  });

  test("drops a CRLF after the closing delimiter", () => {
    expect(splitFrontMatter("---\r\na: 1\r\n---\r\nBody")).toEqual({
      matter: "\r\na: 1\r",
      body: "Body",
    });
  });

  test("strips a byte order mark before looking for the block", () => {
    expect(splitFrontMatter("\uFEFF---\na: 1\n---\nBody").body).toBe("Body");
  });

  test("returns the text unchanged when there is no block", () => {
    expect(splitFrontMatter("# Title\n---\n")).toEqual({
      matter: "",
      body: "# Title\n---\n",
    });
  });

  test("does not read a longer rule as an opening delimiter", () => {
    expect(splitFrontMatter("----\nBody").body).toBe("----\nBody");
  });

  test("runs an unclosed block to the end of the file", () => {
    expect(splitFrontMatter("---\na: 1\n")).toEqual({
      matter: "\na: 1\n",
      body: "",
    });
  });
});
