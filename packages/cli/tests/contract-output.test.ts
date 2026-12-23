import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { scanArgv } from "../src/argv";
import { COMMAND_FLAGS } from "../src/commands/accepted-flags";
import { CliError, HUMAN_STYLE } from "../src/contract/cli-error";
import {
  ENVELOPE_VERSION,
  omitEmpty,
  serializeEnvelope,
} from "../src/contract/envelope";
import {
  canPrompt,
  OUTPUT_MODE,
  outputModeOf,
  type PromptConditions,
} from "../src/contract/output-mode";
import { selectReporter } from "../src/contract/reporter";
import { readCommandFlags } from "../src/flags/parse";

function sink(): { text: string; write(text: string): void } {
  return {
    text: "",
    write(text) {
      this.text += text;
    },
  };
}

describe("envelope", () => {
  test("payloads drop undefined, null, false, empty arrays and empty objects", () => {
    expect(
      omitEmpty({
        a: 1,
        b: undefined,
        c: null,
        d: false,
        e: [],
        f: {},
        g: { h: [] },
        i: [{}, 0, ""],
        j: true,
      }),
    ).toEqual({ a: 1, i: [0, ""], j: true });
  });

  test("a default keeps false and [] but drops null like undefined", () => {
    expect(
      omitEmpty({
        answers: [
          { key: "a", default: false },
          { key: "b", default: [] },
          { key: "c", default: null },
          { key: "d", default: undefined },
        ],
      }),
    ).toEqual({
      answers: [
        { key: "a", default: false },
        { key: "b", default: [] },
        { key: "c" },
        { key: "d" },
      ],
    });
  });

  test("compact by default, two-space indent when pretty; ok:false stays", () => {
    const envelope = {
      v: ENVELOPE_VERSION,
      ok: false,
      command: "add",
      error: { code: "UNKNOWN_FLAG", message: "m", next: [] },
    } as const;
    expect(serializeEnvelope(envelope, { pretty: false })).toBe(
      '{"v":1,"ok":false,"command":"add","error":{"code":"UNKNOWN_FLAG","message":"m"}}',
    );
    expect(serializeEnvelope(envelope, { pretty: true })).toBe(
      JSON.stringify(
        {
          v: 1,
          ok: false,
          command: "add",
          error: { code: "UNKNOWN_FLAG", message: "m" },
        },
        null,
        2,
      ),
    );
  });

  test("an unknown command leaves the command out; empty data stays an object", () => {
    expect(
      serializeEnvelope(
        { v: ENVELOPE_VERSION, ok: true, data: { list: [] } },
        { pretty: false },
      ),
    ).toBe('{"v":1,"ok":true,"data":{}}');
  });
});

describe("reporters", () => {
  afterEach(() => {
    spyOn(console, "error").mockRestore();
    spyOn(console, "log").mockRestore();
  });

  test("json writes exactly one envelope and refuses a second", () => {
    const out = sink();
    const reporter = selectReporter(OUTPUT_MODE.json, {
      stdoutIsTTY: false,
      stdout: out,
    });
    reporter.succeed("version", { data: { version: "1.0.0" }, human: "1.0.0" });
    expect(out.text).toBe(
      '{"v":1,"ok":true,"command":"version","data":{"version":"1.0.0"}}\n',
    );
    expect(() =>
      reporter.fail("add", new CliError({ code: "INTERNAL", message: "x" })),
    ).toThrow("already wrote");
  });

  test("json pretty-prints when stdout is a terminal", () => {
    const out = sink();
    selectReporter(OUTPUT_MODE.json, { stdoutIsTTY: true, stdout: out }).fail(
      undefined,
      new CliError({ code: "UNKNOWN_COMMAND", message: "Unknown command: x" }),
    );
    expect(out.text).toStartWith('{\n  "v": 1,\n  "ok": false,\n  "error"');
  });

  test("human prints the labelled, plain and trailer forms as before", () => {
    const lines: unknown[][] = [];
    spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      lines.push(args);
    });
    const reporter = selectReporter(OUTPUT_MODE.human, { stdoutIsTTY: false });
    reporter.fail("add", new CliError({ code: "INTERNAL", message: "boom" }));
    reporter.fail(
      undefined,
      new CliError({
        code: "UNKNOWN_COMMAND",
        message: "Unknown command: x",
        human: { style: HUMAN_STYLE.plain, trailer: "usage" },
      }),
    );
    expect(lines.map((args) => args.map(String).join(" "))).toEqual([
      expect.stringMatching(/error.* boom$/),
      expect.stringContaining("Unknown command: x"),
      "usage",
    ]);
    expect(lines[0]).toHaveLength(2);
    expect(lines[1]).toHaveLength(1);
  });
});

describe("output mode", () => {
  test("--json selects json; anything else is human", () => {
    expect(outputModeOf(scanArgv(["add", "--json"]))).toBe(OUTPUT_MODE.json);
    expect(outputModeOf(scanArgv(["add", "db"]))).toBe(OUTPUT_MODE.human);
  });

  test("--json and --no-input never take the next word", () => {
    const line = scanArgv(["upgrade", "--json", "db", "--no-input", "x"]);
    const { positional } = readCommandFlags(
      line,
      "upgrade",
      COMMAND_FLAGS.upgrade,
    );
    expect(positional).toEqual(["db", "x"]);
  });

  const interactive: PromptConditions = {
    stdinTTY: true,
    stdoutTTY: true,
    json: false,
    noInput: false,
    yes: false,
    ci: false,
  };

  test("prompts only at a terminal with no opt-out", () => {
    expect(canPrompt(interactive)).toBe(true);
    const blockers: (keyof PromptConditions)[] = [
      "json",
      "noInput",
      "yes",
      "ci",
    ];
    for (const key of blockers) {
      expect(canPrompt({ ...interactive, [key]: true })).toBe(false);
    }
    expect(canPrompt({ ...interactive, stdinTTY: false })).toBe(false);
    expect(canPrompt({ ...interactive, stdoutTTY: false })).toBe(false);
  });
});
