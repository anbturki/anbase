import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prompts } from "@anbase/scaffold";
import { GLOBAL_FLAG_TABLE } from "../src/commands/accepted-flags";
import { initOutcome } from "../src/commands/init";
import { CliError } from "../src/contract/cli-error";
import { CLI_ERROR_CODE, EXIT_CODES } from "../src/contract/codes";
import { reportOutcome } from "../src/contract/command-outcome";
import { CLI_COMMAND } from "../src/contract/commands";
import { ENVELOPE_VERSION, serializeEnvelope } from "../src/contract/envelope";
import { GLOBAL_FLAGS, OUTPUT_MODE } from "../src/contract/output-mode";
import type { Reporter } from "../src/contract/reporter";
import { createJsonReporter } from "../src/contract/reporters/json";
import { lastResortFor, runReported } from "../src/contract/run-reported";
import { pageOf } from "../src/contract/select";
import { withStdoutOnStderr } from "../src/contract/stdout-guard";
import {
  formatInitNextSteps,
  initNextSteps,
  initResumeStep,
} from "../src/results/init";
import { listCursorScope } from "../src/results/list";
import { onlyEnvelope, runCli } from "./support/json-cli";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const JSON_IO = { json: true };
const HUMAN_IO = { json: false };

function tempDir(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "anbase-review-")));
}

function sink(): { write(text: string): void; text: string } {
  return {
    text: "",
    write(text) {
      this.text += text;
    },
  };
}

function parsedLines(text: string): unknown[] {
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
}

// A registered module whose import writes through every stdout path Bun has.
const NOISY_CONFIG = `console.log("log");
console.info("info");
console.debug("debug");
console.table([{ a: 1 }]);
console.dir({ dir: 1 });
console.trace("trace");
process.stdout.write("write\\n");
export default { modules: [] };
`;

describe("--json keeps stdout to one envelope", () => {
  let dir = "";
  beforeEach(() => {
    dir = tempDir();
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("a module that writes to stdout while it loads lands on stderr", async () => {
    writeFileSync(join(dir, "anbase.config.ts"), NOISY_CONFIG);
    const result = await runCli(
      ["list", "base", "--cwd", dir, "--json", "--fields", "id"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toMatchObject({ ok: true, command: "list" });
    for (const word of ["log", "info", "debug", "dir", "trace", "write"]) {
      expect(result.stderr).toContain(word);
    }
  });

  test("the guard restores every writer, nested or not", async () => {
    const before = {
      log: console.log,
      table: console.table,
      write: process.stdout.write,
    };
    await withStdoutOnStderr(async () => {
      const outer = console.log;
      await withStdoutOnStderr(async () => {});
      expect(console.log).toBe(outer);
    });
    expect(console.log).toBe(before.log);
    expect(console.table).toBe(before.table);
    expect(process.stdout.write).toBe(before.write);
  });
});

describe("a result JSON cannot hold still reports one failure", () => {
  afterEach(() => {
    mock.restore();
  });

  test("BigInt data becomes one INTERNAL envelope and exit 1", async () => {
    const out = sink();
    const reporter = createJsonReporter({ pretty: false, stdout: out });
    const exit = await runReported(
      {
        reporter,
        command: () => CLI_COMMAND.list,
        lastResort: lastResortFor(OUTPUT_MODE.json, out),
      },
      async () =>
        reportOutcome(reporter, CLI_COMMAND.list, { data: { total: 1n } }),
    );
    expect(exit).toBe(EXIT_CODES.failed);
    expect(parsedLines(out.text)).toEqual([
      {
        v: ENVELOPE_VERSION,
        ok: false,
        command: CLI_COMMAND.list,
        error: { code: CLI_ERROR_CODE.INTERNAL, message: expect.any(String) },
      },
    ]);
  });

  test("a reporter that throws on the failure itself falls back to the last resort", async () => {
    const out = sink();
    const throwing: Reporter = {
      succeed() {
        throw new TypeError("cannot serialize");
      },
      fail() {
        throw new TypeError("cannot serialize either");
      },
    };
    const exit = await runReported(
      {
        reporter: throwing,
        command: () => CLI_COMMAND.add,
        lastResort: lastResortFor(OUTPUT_MODE.json, out),
      },
      async () => {
        throw new CliError({ code: CLI_ERROR_CODE.DECLINED, message: "no" });
      },
    );
    expect(exit).toBe(EXIT_CODES.failed);
    expect(parsedLines(out.text)).toEqual([
      {
        v: ENVELOPE_VERSION,
        ok: false,
        command: CLI_COMMAND.add,
        error: {
          code: CLI_ERROR_CODE.INTERNAL,
          message: "cannot serialize either",
        },
      },
    ]);
  });

  test("in human mode the last resort is a labelled stderr line", () => {
    const lines: string[] = [];
    spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    });
    lastResortFor(OUTPUT_MODE.human)(
      undefined,
      new CliError({ code: CLI_ERROR_CODE.INTERNAL, message: "boom" }),
    );
    expect(lines).toEqual([expect.stringMatching(/error.* boom$/)]);
  });
});

describe("init next steps", () => {
  test("are fixed commands run in the project directory, with no shell cd", () => {
    expect(initNextSteps("/work/app")).toEqual([
      {
        command: "bun install",
        cwd: "/work/app",
        when: "to install dependencies",
      },
      {
        command: "bun run check",
        cwd: "/work/app",
        when: "to lint and format the project",
      },
    ]);
    expect(initResumeStep("app", "/work")).toEqual({
      command: "anbase init app --force",
      cwd: "/work",
      when: "after fixing the cause, to resume from the failed module",
    });
  });

  test("print for a person from the same list, then point at the README", () => {
    expect(formatInitNextSteps("app")).toBe(
      "  cd app\n  bun install\n  bun run check\nREADME.md has the steps to start it.",
    );
  });
});

describe("init app names", () => {
  let dir = "";
  beforeEach(() => {
    dir = tempDir();
    spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    mock.restore();
    rmSync(dir, { recursive: true, force: true });
  });

  function initWith(appName: string, io = JSON_IO) {
    return initOutcome(
      {
        appName,
        preset: "empty",
        scope: "@app",
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
        exec: async () => OK,
      },
      io,
    );
  }

  test.each(["~root", "-app", ".app", "_app", "@s/~app", "@-s/app"])(
    "%s is refused before anything is written",
    async (name) => {
      const outcome = await initWith(name);
      expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.INVALID_FLAG_VALUE);
      expect(outcome.failure?.message).toContain(
        "starting with a letter or digit",
      );
    },
  );

  test("a name starting with a digit is accepted, and the human next steps name it", async () => {
    const outro = spyOn(prompts, "outro").mockImplementation(() => {});
    spyOn(prompts, "intro").mockImplementation(() => {});
    spyOn(prompts, "note").mockImplementation(() => {});
    const outcome = await initWith("1app", HUMAN_IO);
    expect(outcome.failure).toBeUndefined();
    const last = outro.mock.calls.at(-1)?.[0] ?? "";
    expect(last).toContain("\n  cd 1app\n  bun install\n  bun run check\n");
  });
});

describe("list cursors are bound to the module filter", () => {
  const modules = ["a", "b", "c", "d"];

  test("a cursor from a filtered list is refused without that filter", () => {
    const filtered = pageOf(modules.slice(0, 3), {
      limit: 1,
      scope: listCursorScope(["a", "b", "c"]),
    });
    expect(filtered.nextCursor).toBeDefined();
    expect(() =>
      pageOf(modules, {
        limit: 1,
        cursor: filtered.nextCursor,
        scope: listCursorScope([]),
      }),
    ).toThrow("nextCursor");
  });

  test("the same filter in another order resumes the same list", () => {
    const first = pageOf(modules.slice(0, 3), {
      limit: 1,
      scope: listCursorScope(["a", "b", "c"]),
    });
    const next = pageOf(modules.slice(0, 3), {
      limit: 1,
      cursor: first.nextCursor,
      scope: listCursorScope(["c", "a", "b"]),
    });
    expect(next.items).toEqual(["b"]);
  });
});

describe("list --json keeps answer defaults", () => {
  test("a boolean answer defaulting to false says so", async () => {
    const dir = tempDir();
    try {
      const result = await runCli(
        ["list", "client", "--json", "--fields", "answers"],
        dir,
      );
      expect(result.exit).toBe(0);
      expect(onlyEnvelope(result)).toMatchObject({
        data: {
          modules: [
            {
              id: "client",
              answers: {
                sameOriginApiProxy: { kind: "boolean", default: false },
              },
            },
          ],
        },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("only default keeps an empty value; other false and empty values still go", () => {
    const text = serializeEnvelope(
      {
        v: ENVELOPE_VERSION,
        ok: true,
        data: {
          answers: { a: { kind: "boolean", default: false, hidden: false } },
          b: { default: [], other: [] },
          truncated: false,
        },
      },
      { pretty: false },
    );
    expect(JSON.parse(text)).toEqual({
      v: ENVELOPE_VERSION,
      ok: true,
      data: {
        answers: { a: { kind: "boolean", default: false } },
        b: { default: [] },
      },
    });
  });
});

describe("global flags", () => {
  test("come from the parser's global table, not a second list", () => {
    expect<readonly string[]>(GLOBAL_FLAGS).toEqual(
      Object.keys(GLOBAL_FLAG_TABLE),
    );
  });
});
