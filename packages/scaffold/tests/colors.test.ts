import { afterEach, describe, expect, test } from "bun:test";
import {
  COLOR_FLAGS,
  COLOR_FORMATS,
  type ColorSource,
  colorSupport,
  colors,
  configureColors,
  createColors,
  createLogger,
  withColors,
} from "../src";

// Bytes picocolors 1.1.1 wrote for the same calls.
const ESC = "\u001b[";
const PICOCOLORS_BYTES = {
  bold: `${ESC}1mx${ESC}22m`,
  dim: `${ESC}2mx${ESC}22m`,
  black: `${ESC}30mx${ESC}39m`,
  red: `${ESC}31mx${ESC}39m`,
  green: `${ESC}32mx${ESC}39m`,
  yellow: `${ESC}33mx${ESC}39m`,
  magenta: `${ESC}35mx${ESC}39m`,
  cyan: `${ESC}36mx${ESC}39m`,
  white: `${ESC}37mx${ESC}39m`,
  gray: `${ESC}90mx${ESC}39m`,
  bgRed: `${ESC}41mx${ESC}49m`,
  bgCyan: `${ESC}46mx${ESC}49m`,
} as const;

function source(overrides: Partial<ColorSource> = {}): ColorSource {
  return {
    env: {},
    argv: [],
    platform: "darwin",
    stdout: { isTTY: false },
    ...overrides,
  };
}

describe("createColors", () => {
  const on = createColors(true);

  test.each([...COLOR_FORMATS])(
    "%s writes the same escapes as picocolors",
    (format) => {
      expect(on[format]("x")).toBe(PICOCOLORS_BYTES[format]);
    },
  );

  test("a nested colour reopens the outer one, as picocolors did", () => {
    expect(on.red(`a${on.green("b")}c`)).toBe(
      `${ESC}31ma${ESC}32mb${ESC}31mc${ESC}39m`,
    );
    expect(on.bold(`a${on.dim("b")}c`)).toBe(
      `${ESC}1ma${ESC}2mb${ESC}22m${ESC}1mc${ESC}22m`,
    );
  });

  test("numbers and empty text", () => {
    expect(on.cyan(3)).toBe(`${ESC}36m3${ESC}39m`);
    expect(on.red("")).toBe(`${ESC}31m${ESC}39m`);
  });

  test("disabled returns the text unchanged", () => {
    const off = createColors(false);
    for (const format of COLOR_FORMATS) expect(off[format]("x")).toBe("x");
    expect(off.dim(7)).toBe("7");
  });

  test("the logger takes its colours as an option", () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (line: string) => lines.push(line);
    try {
      createLogger({ colors: createColors(false) }).step("done");
      createLogger({ colors: on }).step("done");
    } finally {
      console.log = original;
    }
    expect(lines).toEqual([
      "│ ◇ done",
      `${ESC}90m│${ESC}39m ${ESC}32m◇${ESC}39m done`,
    ]);
  });
});

describe("colorSupport", () => {
  test.each([
    ["piped, nothing set", source(), false],
    ["a TTY", source({ stdout: { isTTY: true } }), true],
    [
      "a dumb TTY",
      source({ stdout: { isTTY: true }, env: { TERM: "dumb" } }),
      false,
    ],
    ["FORCE_COLOR=1", source({ env: { FORCE_COLOR: "1" } }), true],
    ["FORCE_COLOR=0", source({ env: { FORCE_COLOR: "0" } }), true],
    ["FORCE_COLOR empty", source({ env: { FORCE_COLOR: "" } }), false],
    ["CI=1", source({ env: { CI: "1" } }), true],
    ["--color", source({ argv: ["--color"] }), true],
    ["Windows", source({ platform: "win32" }), true],
    [
      "NO_COLOR over FORCE_COLOR",
      source({ env: { NO_COLOR: "1", FORCE_COLOR: "1" } }),
      false,
    ],
    [
      "NO_COLOR empty",
      source({ env: { NO_COLOR: "" }, stdout: { isTTY: true } }),
      true,
    ],
    [
      "--no-color over a TTY",
      source({ argv: ["--no-color"], stdout: { isTTY: true } }),
      false,
    ],
  ] as const)("%s", (_name, input, expected) => {
    expect(colorSupport(input)).toBe(expected);
  });

  test("CI=false counts as CI by default, as picocolors did", () => {
    expect(colorSupport(source({ env: { CI: "false" } }))).toBe(true);
  });

  test("isCi replaces the CI rule", () => {
    const strict = { isCi: (env: ColorSource["env"]) => env.CI === "true" };
    expect(colorSupport(source({ env: { CI: "false" } }), strict)).toBe(false);
    expect(colorSupport(source({ env: { CI: "true" } }), strict)).toBe(true);
  });
});

describe("the shared colors", () => {
  afterEach(() => configureColors(false));

  test("configureColors switches them, and loggers built without colors", () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (line: string) => lines.push(line);
    try {
      const log = createLogger();
      configureColors(false);
      log.step("done");
      configureColors(true);
      log.step("done");
    } finally {
      console.log = original;
    }
    expect(lines).toEqual([
      "│ ◇ done",
      `${ESC}90m│${ESC}39m ${ESC}32m◇${ESC}39m done`,
    ]);
  });

  test("withColors applies inside and restores after, even on a throw", async () => {
    configureColors(false);
    await withColors(true, async () => {
      expect(colors.red("x")).toBe(PICOCOLORS_BYTES.red);
    });
    expect(colors.red("x")).toBe("x");
    await expect(
      withColors(true, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(colors.red("x")).toBe("x");
  });

  test("COLOR_FLAGS are the switches colorSupport reads", () => {
    const on = source({ argv: [`--${COLOR_FLAGS.color}`] });
    const off = source({
      argv: [`--${COLOR_FLAGS.noColor}`],
      env: { FORCE_COLOR: "1" },
    });
    expect(colorSupport(on)).toBe(true);
    expect(colorSupport(off)).toBe(false);
  });
});
