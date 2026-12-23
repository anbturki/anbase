import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExecError } from "@anbase/scaffold";
import { writtenFormatter } from "../src/formatter";

let dir: string;
let calls: { cmd: string; args: readonly string[] }[];
let warnings: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-formatter-"));
  calls = [];
  warnings = [];
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const ok = async (cmd: string, args: readonly string[]) => {
  calls.push({ cmd, args });
  return { stdout: "", stderr: "", exitCode: 0 };
};

describe("writtenFormatter", () => {
  test("formats only the written paths, without lint fixes", async () => {
    writeFileSync(join(dir, "biome.json"), "{}\n");
    await writtenFormatter(ok, (m) => warnings.push(m))(dir, ["package.json"]);
    const args = calls[0]?.args ?? [];
    expect(args.slice(0, 3)).toEqual(["@biomejs/biome", "format", "--write"]);
    expect(args).not.toContain("check");
    expect(args.at(-1)).toBe("package.json");
    expect(warnings).toEqual([]);
  });

  test("a project without biome.json is left alone", async () => {
    await writtenFormatter(ok)(dir, ["package.json"]);
    expect(calls).toEqual([]);
  });

  test("a formatter failure is reported as a warning, not thrown", async () => {
    writeFileSync(join(dir, "biome.json"), "{}\n");
    const failing = async (cmd: string, args: readonly string[]) => {
      throw new ExecError("failed", cmd, args, 1, "", "parse error in x");
    };
    await writtenFormatter(failing, (m) => warnings.push(m))(dir, ["a.json"]);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain("a.json");
    expect(warnings[0]).toContain("parse error in x");
  });
});
