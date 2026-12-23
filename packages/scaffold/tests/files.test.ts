import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  copyTemplate,
  FileConflictError,
  interpolate,
  write,
} from "../src/files";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-files-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("interpolate", () => {
  test("substitutes {{name}} with the matching variable", () => {
    expect(interpolate("hello {{name}}", { name: "world" })).toBe(
      "hello world",
    );
  });

  test("supports surrounding whitespace inside the placeholder", () => {
    expect(interpolate("{{ greeting }} world", { greeting: "hi" })).toBe(
      "hi world",
    );
  });

  test("substitutes the same variable in multiple positions", () => {
    expect(interpolate("{{x}}-{{x}}", { x: "a" })).toBe("a-a");
  });

  test("throws on a missing variable", () => {
    expect(() => interpolate("{{missing}}", {})).toThrow(
      /Missing template variable: missing/,
    );
  });

  test("ignores text outside placeholders", () => {
    expect(interpolate("plain text", { x: "ignored" })).toBe("plain text");
  });
});

describe("copyTemplate", () => {
  test("interpolates while copying", async () => {
    const src = join(dir, "src.tpl");
    const dst = join(dir, "out.txt");
    writeFileSync(src, "hello {{who}}\n");

    await copyTemplate(src, dst, { who: "anbase" });

    expect(readFileSync(dst, "utf8")).toBe("hello anbase\n");
  });

  test("refuses to overwrite by default", async () => {
    const src = join(dir, "src.tpl");
    const dst = join(dir, "out.txt");
    writeFileSync(src, "x");
    writeFileSync(dst, "existing");

    await expect(copyTemplate(src, dst, {})).rejects.toBeInstanceOf(
      FileConflictError,
    );
  });

  test("overwrites when opts.overwrite is true", async () => {
    const src = join(dir, "src.tpl");
    const dst = join(dir, "out.txt");
    writeFileSync(src, "new");
    writeFileSync(dst, "old");

    await copyTemplate(src, dst, {}, { overwrite: true });

    expect(readFileSync(dst, "utf8")).toBe("new");
  });
});

describe("write", () => {
  test("creates intermediate directories", async () => {
    const target = join(dir, "a", "b", "c.txt");
    await write(target, "hi");
    expect(readFileSync(target, "utf8")).toBe("hi");
  });

  test("refuses to overwrite an existing file by default", async () => {
    const target = join(dir, "out.txt");
    writeFileSync(target, "existing");
    await expect(write(target, "new")).rejects.toBeInstanceOf(
      FileConflictError,
    );
  });
});
