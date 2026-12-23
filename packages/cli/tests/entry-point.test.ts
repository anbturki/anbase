import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isEntryPoint } from "../src/entry-point";

describe("isEntryPoint", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-entry-"));
    file = join(dir, "index.js");
    writeFileSync(file, "");
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("true when the process was started with this file", () => {
    expect(isEntryPoint(pathToFileURL(file).href, file)).toBe(true);
  });

  test("true through a symlinked bin", () => {
    const link = join(dir, "anbase");
    symlinkSync(file, link);
    expect(isEntryPoint(pathToFileURL(file).href, link)).toBe(true);
  });

  test("false when imported from another entry or with no script", () => {
    expect(isEntryPoint(pathToFileURL(file).href, join(dir, "other.js"))).toBe(
      false,
    );
    expect(isEntryPoint(pathToFileURL(file).href, undefined)).toBe(false);
  });
});

describe("importing @anbase/cli does not run the CLI", () => {
  test("a Node import exits 0 and prints nothing", async () => {
    const proc = Bun.spawn(
      ["node", "--input-type=module", "-e", 'await import("@anbase/cli");'],
      {
        cwd: join(import.meta.dir, ".."),
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    expect({ code, stdout, stderr }).toEqual({
      code: 0,
      stdout: "",
      stderr: "",
    });
  });
});
