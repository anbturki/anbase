import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, ExecError } from "@anbase/scaffold";
import { formatInPlace } from "../src/modules/formatted";

const PATH = "schema.ts";
let dir: string;
let calls: string[][];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-format-in-place-"));
  calls = [];
  writeFileSync(join(dir, PATH), "export const a=1\n");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function diskCtx(stdout: string, fail = false) {
  return createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    exec: async (cmd, args) => {
      calls.push([cmd, ...args]);
      if (fail) throw new ExecError("failed", cmd, args, 1, "", "bad syntax");
      return { stdout, stderr: "", exitCode: 0 };
    },
  });
}

test("rewrites a generated file as the project's biome formats it", async () => {
  writeFileSync(join(dir, "biome.json"), "{}\n");
  const ctx = await diskCtx("export const a = 1;\n");
  await formatInPlace(ctx, PATH);
  expect(readFileSync(join(dir, PATH), "utf8")).toBe("export const a = 1;\n");
  expect(calls[0]).toContain(`--stdin-file-path=${PATH}`);
  expect(ctx.ledger.take()).toEqual([]);
});

test("a project without biome keeps the file as generated", async () => {
  await formatInPlace(await diskCtx("export const a = 1;\n"), PATH);
  expect(readFileSync(join(dir, PATH), "utf8")).toBe("export const a=1\n");
  expect(calls).toEqual([]);
});

test("a biome failure keeps the file as generated", async () => {
  writeFileSync(join(dir, "biome.json"), "{}\n");
  await formatInPlace(await diskCtx("", true), PATH);
  expect(readFileSync(join(dir, PATH), "utf8")).toBe("export const a=1\n");
});
