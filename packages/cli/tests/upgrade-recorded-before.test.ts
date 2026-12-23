import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, createLogger, readManifest, run } from "@anbase/scaffold";
import { type AnswerableModule, recordedBeforeFills } from "../src/answers";
import { upgradeCommand } from "../src/commands/upgrade";
import { outcomeExit } from "../src/results/command-io";
import {
  parseUpgradeFiles,
  UpgradeFilesError,
  unmatchedUpgradeFiles,
} from "../src/upgrade-files";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};
const MODE_FILE = "mode.txt";
const TSCONFIG = "tsconfig.json";

let dir: string;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;
let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-recorded-before-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  logSpy.mockRestore();
  errorSpy.mockRestore();
  rmSync(dir, { recursive: true, force: true });
});

// 0.1.0 wrote "off" and took no answer; 0.2.0 makes it an answer, "on" by default.
const V1: AnswerableModule = {
  id: "mode",
  name: "mode",
  description: "",
  category: "base",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.write(MODE_FILE, "off\n", { overwrite: true });
  },
};

const V2: AnswerableModule = {
  ...V1,
  version: "0.2.0",
  answerSpecs: {
    mode: {
      kind: "choice",
      values: ["on", "off"],
      description: "mode (default: on)",
      default: "on",
      recordedBefore: { version: "0.2.0", value: "off" },
    },
  },
  async apply(ctx, answers) {
    await ctx.write(MODE_FILE, `${String(answers.mode ?? "on")}\n`, {
      overwrite: true,
    });
  },
};

async function scaffold(module: AnswerableModule): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "empty",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, [module]);
}

function upgrade(
  module: AnswerableModule,
  flags: { apply?: boolean; answers?: string[] } = {},
) {
  return upgradeCommand({
    moduleIds: [],
    apply: flags.apply ?? false,
    adopt: [],
    keep: [],
    take: [],
    answers: flags.answers ?? [],
    assumeDefaults: false,
    cwd: dir,
    modules: [module],
    format: noFormat,
    formatWritten: noFormat,
    exec: async () => OK,
  }).then(outcomeExit);
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

async function recordedAnswers() {
  return (await readManifest(dir))?.modules.mode?.answers;
}

describe("anbase upgrade fills a recordedBefore answer", () => {
  test("a project recorded before the answer keeps what it rendered, and --apply records it", async () => {
    await scaffold(V1);
    expect(await upgrade(V2)).toBe(0);
    expect(printed()).toContain("mode.mode=off");
    expect(printed()).toContain("recorded before mode 0.2.0");

    expect(await upgrade(V2, { apply: true })).toBe(0);
    expect(readFileSync(join(dir, MODE_FILE), "utf8")).toBe("off\n");
    expect(await recordedAnswers()).toEqual({ mode: "off" });
  });

  test("a passed --answer wins over the fill", async () => {
    await scaffold(V1);
    expect(await upgrade(V2, { apply: true, answers: ["mode.mode=on"] })).toBe(
      0,
    );
    expect(printed()).not.toContain("recorded before mode");
    expect(readFileSync(join(dir, MODE_FILE), "utf8")).toBe("on\n");
    expect(await recordedAnswers()).toEqual({ mode: "on" });
  });

  test("a project at the new version gets no fill", async () => {
    await scaffold(V2);
    expect(await upgrade(V2)).toBe(0);
    expect(printed()).not.toContain("recorded before mode");
  });

  test("a filtered upgrade of another module still records the fill", async () => {
    const other: AnswerableModule = {
      id: "other",
      name: "other",
      description: "",
      category: "base",
      version: "0.1.0",
      async apply(ctx) {
        await ctx.write("other.txt", "x\n", { overwrite: true });
      },
    };
    await scaffold(V1);
    await scaffold(other);
    const code = await upgradeCommand({
      moduleIds: ["other"],
      apply: true,
      adopt: [],
      keep: [],
      take: [],
      answers: [],
      assumeDefaults: false,
      cwd: dir,
      modules: [V2, other],
      format: noFormat,
      formatWritten: noFormat,
      exec: async () => OK,
    }).then(outcomeExit);
    expect(code).toBe(0);
    expect(await recordedAnswers()).toEqual({ mode: "off" });
    expect(readFileSync(join(dir, MODE_FILE), "utf8")).toBe("off\n");
  });
});

describe("recordedBeforeFills guards", () => {
  function manifestAt(version: string) {
    const at = "2026-09-01T00:00:00.000Z";
    return {
      version: 2,
      scope: "@demo",
      appName: "demo",
      preset: "empty",
      createdAt: at,
      modules: { mode: { version, appliedAt: at } },
      files: {},
    };
  }

  test("a manifest version that is not a version gets no fill", () => {
    expect(recordedBeforeFills([V2], manifestAt("latest"))).toEqual([]);
    expect(recordedBeforeFills([V2], manifestAt("0.1.0"))).toHaveLength(1);
  });

  test("a recordedBefore value its own spec refuses fails naming the answer", () => {
    const broken: AnswerableModule = {
      ...V2,
      answerSpecs: {
        mode: {
          kind: "choice",
          values: ["on", "off"],
          description: "mode",
          default: "on",
          recordedBefore: { version: "0.2.0", value: "maybe" },
        },
      },
    };
    expect(() => recordedBeforeFills([broken], manifestAt("0.1.0"))).toThrow(
      "mode: answerSpecs.mode.recordedBefore.value is not a value the answer takes",
    );
  });
});

// A module that rewrites tsconfig.json the project already had, so it is patched.
const TS_V1: AnswerableModule = {
  id: "ts",
  name: "ts",
  description: "",
  category: "base",
  version: "0.1.0",
  async apply(ctx) {
    if (await ctx.exists(TSCONFIG)) await ctx.read(TSCONFIG);
    await ctx.write(
      TSCONFIG,
      '{\n  "compilerOptions": {\n    "strict": true\n  }\n}\n',
      {
        overwrite: true,
      },
    );
  },
};
const TS_V2: AnswerableModule = {
  ...TS_V1,
  version: "0.2.0",
  async apply(ctx) {
    if (await ctx.exists(TSCONFIG)) await ctx.read(TSCONFIG);
    await ctx.write(
      TSCONFIG,
      '{\n  "compilerOptions": {\n    "strict": true,\n    "noEmit": true\n  }\n}\n',
      { overwrite: true },
    );
  },
};

describe("anbase.config.ts upgrade.files", () => {
  async function commentedProject(config: string): Promise<void> {
    writeFileSync(join(dir, TSCONFIG), "{}\n");
    await scaffold(TS_V1);
    writeFileSync(
      join(dir, TSCONFIG),
      '{\n  "compilerOptions": {\n    // strict everywhere\n    "strict": true\n  }\n}\n',
    );
    writeFileSync(join(dir, "anbase.config.ts"), config);
  }

  test("format jsonc merges a commented tsconfig.json key by key", async () => {
    await commentedProject(
      'export default { modules: [], upgrade: { files: { "tsconfig.json": { format: "jsonc" } } } };\n',
    );
    expect(await upgrade(TS_V2, { apply: true })).toBe(0);
    expect(readFileSync(join(dir, TSCONFIG), "utf8")).toBe(
      '{\n  "compilerOptions": {\n    // strict everywhere\n    "strict": true,\n    "noEmit": true\n  }\n}\n',
    );
  });

  test("an entry naming no rendered file is reported as doing nothing", async () => {
    await commentedProject(
      'export default { modules: [], upgrade: { files: { "./tsconfig.json": { format: "jsonc" }, "nope.json": { format: "json" } } } };\n',
    );
    expect(await upgrade(TS_V2)).toBe(0);
    expect(printed()).toContain(
      "upgrade.files names files no module renders, so they change nothing: nope.json",
    );
    expect(printed()).not.toContain("change nothing: tsconfig.json");
  });

  test("a malformed entry exits 1 naming the valid formats, before anything is written", async () => {
    await commentedProject(
      'export default { modules: [], upgrade: { files: { "tsconfig.json": { format: "toml" } } } };\n',
    );
    const before = readFileSync(join(dir, TSCONFIG), "utf8");
    expect(await upgrade(TS_V2, { apply: true })).toBe(1);
    const errors = errorSpy.mock.calls.map((call) => call.join(" ")).join("\n");
    expect(errors).toContain(
      "format must be one of json, jsonc, env, yaml, text",
    );
    expect(readFileSync(join(dir, TSCONFIG), "utf8")).toBe(before);
  });
});

describe("parseUpgradeFiles", () => {
  const where = "upgrade.files";

  test("reads format and layout per path", () => {
    expect(
      parseUpgradeFiles(where, {
        "apps/backend/tsconfig.json": {
          format: "jsonc",
          layout: { indent: "\t", eol: "\r\n", lineWidth: 0 },
        },
      }),
    ).toEqual({
      "apps/backend/tsconfig.json": {
        format: "jsonc",
        layout: { indent: "\t", eol: "\r\n", lineWidth: 0 },
      },
    });
    expect(parseUpgradeFiles(where, undefined)).toEqual({});
  });

  test("a leading ./ is dropped, so the path matches the manifest's", () => {
    expect(
      parseUpgradeFiles(where, { "./a/x.json": { format: "json" } }),
    ).toEqual({ "a/x.json": { format: "json", layout: undefined } });
  });

  test("a path named like an Object.prototype member is an own entry", () => {
    const files = parseUpgradeFiles(where, { constructor: { format: "text" } });
    expect(Object.hasOwn(files, "constructor")).toBe(true);
    expect(unmatchedUpgradeFiles(files, {})).toEqual(["constructor"]);
    expect(unmatchedUpgradeFiles({}, { constructor: {} })).toEqual([]);
  });

  const bad: [string, unknown, string][] = [
    ["an absolute path", { "/etc/x.json": {} }, "relative to the project root"],
    ["a path leaving the project", { "../x.json": {} }, "no empty, . or .."],
    ["an empty segment", { "a//x.json": {} }, "no empty, . or .."],
    ["a . segment", { "a/./x.json": {} }, "no empty, . or .."],
    ["one path twice", { "x.json": {}, "./x.json": {} }, "names x.json twice"],
    ["an unknown key", { "x.json": { formt: "json" } }, "unknown: formt"],
    [
      "a mixed indent",
      { "x.json": { layout: { indent: " \t" } } },
      "spaces or one tab",
    ],
    ["an unknown eol", { "x.json": { layout: { eol: "\r" } } }, "layout.eol"],
    [
      "a negative lineWidth",
      { "x.json": { layout: { lineWidth: -1 } } },
      "whole number",
    ],
    ["a list", ["x.json"], "must map file paths"],
  ];
  test.each(bad)("refuses %s", (_name, raw, message) => {
    expect(() => parseUpgradeFiles(where, raw)).toThrow(UpgradeFilesError);
    expect(() => parseUpgradeFiles(where, raw)).toThrow(message);
  });
});
