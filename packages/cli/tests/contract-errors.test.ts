import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { UpgradeBlockedError } from "@anbase/scaffold";
import { AnswerError } from "../src/answers";
import { CliError } from "../src/contract/cli-error";
import {
  CLI_ERROR_CODES,
  CLI_ERROR_EXITS,
  EXIT_CODES,
  exitCodeOf,
} from "../src/contract/codes";
import { ERROR_CLASS_CODES, toCliError } from "../src/contract/error-map";
import { RenderRefusedError } from "../src/render-check";

const SOURCE_ROOTS = [
  resolve(import.meta.dir, "../src"),
  resolve(import.meta.dir, "../../scaffold/src"),
];
const EXPORTED_ERROR_CLASS = /^export class (\w+) extends \w*Error\b/gm;

async function exportedErrorClasses(): Promise<string[]> {
  const names: string[] = [];
  for (const root of SOURCE_ROOTS) {
    const files = await readdir(root, { recursive: true });
    for (const file of files.filter((name) => name.endsWith(".ts"))) {
      const text = await Bun.file(join(root, file)).text();
      for (const match of text.matchAll(EXPORTED_ERROR_CLASS)) {
        names.push(match[1] ?? "");
      }
    }
  }
  return names.filter((name) => name !== CliError.name).sort();
}

describe("every typed error has a code", () => {
  test("each exported error class in cli and scaffold is mapped", async () => {
    const mapped = ERROR_CLASS_CODES.map(([errorClass]) => errorClass.name);
    expect(mapped.sort()).toEqual(await exportedErrorClasses());
  });

  test("a subclass is listed before the class it extends", () => {
    ERROR_CLASS_CODES.forEach(([child], childAt) => {
      ERROR_CLASS_CODES.forEach(([parent], parentAt) => {
        if (child.prototype instanceof parent) {
          expect(childAt).toBeLessThan(parentAt);
        }
      });
    });
  });

  test("a subclass gets its own code, not its parent's", () => {
    expect(toCliError(new RenderRefusedError("x", "no")).code).toBe(
      "RENDER_REFUSED",
    );
    expect(toCliError(new AnswerError("no")).code).toBe("INVALID_ANSWER");
  });

  test("the message is the one human output printed, and a hint is added", () => {
    const error = toCliError(new UpgradeBlockedError([".env.example"]));
    expect(error.code).toBe("UPGRADE_BLOCKED");
    expect(error.exit).toBe(EXIT_CODES.failed);
    expect(error.message).toBe(
      "Refusing to apply: patched file(s) have changes that cannot be applied safely: .env.example",
    );
    expect(error.hint).toContain("--keep or --take");
  });

  test("an unknown error or thrown value is INTERNAL with exit 1", () => {
    expect(toCliError(new Error("boom"))).toMatchObject({
      code: "INTERNAL",
      exit: 1,
      message: "boom",
    });
    expect(toCliError("plain")).toMatchObject({
      code: "INTERNAL",
      message: "plain",
    });
  });

  test("a CliError passes through unchanged", () => {
    const error = new CliError({ code: "UNKNOWN_FLAG", message: "x" });
    expect(toCliError(error)).toBe(error);
  });
});

describe("exit codes", () => {
  test("usage codes exit 2, cancel 130, everything else 1", () => {
    const usage = ["UNKNOWN_COMMAND", "UNKNOWN_FLAG", "MISSING_FLAG_VALUE"];
    for (const code of CLI_ERROR_CODES) {
      const exit = exitCodeOf(code);
      if (usage.includes(code)) expect(exit).toBe(2);
      if (code === "CANCELLED") expect(exit).toBe(130);
      if (code === "INTERNAL") expect(exit).toBe(1);
    }
    expect(Object.keys(CLI_ERROR_EXITS).sort()).toEqual(
      [...CLI_ERROR_CODES].sort(),
    );
  });
});
