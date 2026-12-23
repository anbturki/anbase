import { describe, expect, test } from "bun:test";
import {
  applyKeyEdits,
  EOL,
  formatKeyValue,
  KEY_FORMATS,
  KeyEditError,
  type KeyEditor,
  type KeyFormat,
  keyEditorFor,
  keyFormatOf,
  mergeKeys,
  mergeKeyTexts,
  readKey,
  removeEdit,
  removeKey,
  selectKeyEditor,
  setEdit,
  setKey,
  UNSAFE_KEYS,
} from "../src";
import { sameValue } from "../src/edit/tree";
import { verifying } from "../src/edit/verify";

const jsonc = selectKeyEditor("jsonc");
const json = selectKeyEditor("json");
const env = selectKeyEditor("env");
const yaml = selectKeyEditor("yaml");

const WRANGLER = `{
  // Worker name, per environment below
  "name": "app-backend",
  "main": "src/worker.ts",
  /* bindings */
  "env": {
    "staging": {
      // staging vars
      "vars": { "LOG_LEVEL": "debug" },
    },
  },
}
`;

describe("keyFormatOf", () => {
  const cases: [string, KeyFormat | null][] = [
    ["apps/backend/wrangler.jsonc", "jsonc"],
    ["package.json", "json"],
    [".env.local", "env"],
    ["compose.yml", "yaml"],
    ["next.config.ts", null],
  ];
  test.each(cases)("%s reads as %s", (path, format) => {
    expect(keyFormatOf(path)).toBe(format);
  });

  test("every key format has an editor", () => {
    for (const format of KEY_FORMATS) {
      expect(selectKeyEditor(format).format).toBe(format);
    }
  });
});

describe("jsonc", () => {
  test("parses comments and trailing commas", () => {
    expect(readKey(jsonc, WRANGLER, ["env", "staging", "vars"])).toEqual({
      LOG_LEVEL: "debug",
    });
  });

  test("setting a nested key keeps every comment and the file's indentation", () => {
    const out = setKey(jsonc, WRANGLER, ["env", "staging", "vars", "A"], "1");
    expect(out).toContain("// Worker name, per environment below");
    expect(out).toContain("/* bindings */");
    expect(out).toContain("// staging vars");
    expect(readKey(jsonc, out, ["env", "staging", "vars"])).toEqual({
      LOG_LEVEL: "debug",
      A: "1",
    });
  });

  test("a new object path is created with the document's indentation", () => {
    const tabbed = '{\n\t"name": "x"\n}\n';
    const out = setKey(jsonc, tabbed, ["observability", "enabled"], true);
    expect(out).toBe(
      '{\n\t"name": "x",\n\t"observability": {\n\t\t"enabled": true\n\t}\n}\n',
    );
  });

  test("removing a key leaves the rest of the text as it was", () => {
    const out = removeKey(jsonc, WRANGLER, ["main"]);
    expect(out).toBe(WRANGLER.replace('\n  "main": "src/worker.ts",', ""));
  });

  test("removing the last key keeps a comment ending the line above", () => {
    const text = '{\n  "a": 1, // about a\n  // about b\n  "b": 2\n}\n';
    expect(removeKey(jsonc, text, ["b"])).toBe('{\n  "a": 1 // about a\n}\n');
  });

  test("removing the first key takes its comment and trailing comment", () => {
    const text = '{\n  // about a\n  "a": 1, // a\n  "b": 2\n}\n';
    expect(removeKey(jsonc, text, ["a"])).toBe('{\n  "b": 2\n}\n');
  });

  test("removing a key from an inline object keeps the line", () => {
    const text = '{\n  "vars": { "A": "1", "B": "2" }\n}\n';
    expect(removeKey(jsonc, text, ["vars", "B"])).toBe(
      '{\n  "vars": { "A": "1" }\n}\n',
    );
  });

  test("a scalar set inside an inline object keeps the object on one line", () => {
    const text = '{\n  "vars": { "A": "1", "B": "2" }\n}\n';
    expect(setKey(jsonc, text, ["vars", "A"], "9")).toBe(
      '{\n  "vars": { "A": "9", "B": "2" }\n}\n',
    );
  });

  test("CRLF line endings are kept", () => {
    const text = '{\r\n  "a": 1,\r\n  // b\r\n  "b": 2\r\n}\r\n';
    const removed = removeKey(jsonc, text, ["b"]);
    expect(removed).toBe('{\r\n  "a": 1\r\n}\r\n');
    expect(setKey(jsonc, removed, ["c"], 3)).toBe(
      '{\r\n  "a": 1,\r\n  "c": 3\r\n}\r\n',
    );
  });

  test("setting a key to the value it holds changes nothing", () => {
    expect(setKey(jsonc, WRANGLER, ["name"], "app-backend")).toBe(WRANGLER);
  });

  test("text that is not JSONC is refused", () => {
    expect(() => setKey(jsonc, "{ nope", ["a"], 1)).toThrow(KeyEditError);
  });
});

describe("removeKey guarded by the expected value", () => {
  const pkg = '{\n  "name": "a",\n  "packageManager": "bun@1.2.0"\n}\n';

  test("removes while the key holds the expected value", () => {
    const out = removeKey(json, pkg, ["packageManager"], {
      expected: "bun@1.2.0",
    });
    expect(JSON.parse(out)).toEqual({ name: "a" });
  });

  test("leaves a key that no longer holds the expected value", () => {
    expect(
      removeKey(json, pkg, ["packageManager"], { expected: "bun@1.1.0" }),
    ).toBe(pkg);
  });

  test("an absent key leaves the text unchanged", () => {
    expect(removeKey(json, pkg, ["nope"])).toBe(pkg);
  });

  test("package.json by name keeps its conventional key order", () => {
    const editor = keyEditorFor("apps/client/package.json");
    if (!editor) throw new Error("no editor");
    const out = setKey(editor, '{"version":"1.0.0"}', ["name"], "a");
    expect(Object.keys(JSON.parse(out))).toEqual(["name", "version"]);
  });
});

describe("env", () => {
  const text = "# Base URL\nAPI_URL=http://a\n\n# Old token\nOLD=1\n\nKEEP=2\n";

  test("removing a key drops its comment block and the blank line after it", () => {
    expect(removeKey(env, text, ["OLD"])).toBe(
      "# Base URL\nAPI_URL=http://a\n\nKEEP=2\n",
    );
  });

  test("a new key takes its comment from the template, with the value set", () => {
    const out = setKey(env, "A=1\n", ["NEW"], "x", {
      template: "# The new one\nNEW=default\n",
    });
    expect(out).toBe("A=1\n\n# The new one\nNEW=x\n\n");
  });

  test("an existing key is edited in place", () => {
    expect(setKey(env, text, ["API_URL"], "http://b")).toBe(
      text.replace("http://a", "http://b"),
    );
  });
});

describe("yaml", () => {
  test("removing a key keeps the document's comments", () => {
    const doc = "# notes\nservices:\n  api:\n    image: a\n    old: 1\n";
    expect(removeKey(yaml, doc, ["services", "api", "old"])).toBe(
      "# notes\nservices:\n  api:\n    image: a\n",
    );
  });
});

describe("applyKeyEdits", () => {
  test("applies sets and removes in order", () => {
    const out = applyKeyEdits(json, '{"a":1,"b":2}', [
      setEdit(["c"], 3),
      removeEdit(["a"]),
    ]);
    expect(JSON.parse(out)).toEqual({ b: 2, c: 3 });
  });
});

describe("mergeKeys", () => {
  const ancestor = (value: Record<string, unknown>) => ({
    value,
    ancestor: true,
  });

  test("add, update and conflict against an ancestor", () => {
    const changes = mergeKeys({
      base: ancestor({ a: 1, b: 1 }),
      local: { a: 1, b: 5 },
      next: { a: 2, b: 2, c: 3 },
    });
    expect(changes).toEqual([
      { path: ["a"], op: "update", next: 2, local: 1 },
      { path: ["b"], op: "conflict", next: 2, local: 5 },
      { path: ["c"], op: "add", next: 3 },
    ]);
  });

  test("a key next dropped is removed while the local value is the base's", () => {
    expect(
      mergeKeys({
        base: ancestor({ name: "a", packageManager: "bun@1.2.0" }),
        local: { name: "a", packageManager: "bun@1.2.0" },
        next: { name: "a" },
      }),
    ).toEqual([
      {
        path: ["packageManager"],
        op: "remove",
        removal: true,
        local: "bun@1.2.0",
      },
    ]);
  });

  test("a dropped key edited locally is a conflict", () => {
    expect(
      mergeKeys({
        base: ancestor({ packageManager: "bun@1.2.0" }),
        local: { packageManager: "bun@1.3.0" },
        next: {},
      }),
    ).toEqual([
      {
        path: ["packageManager"],
        op: "conflict",
        removal: true,
        local: "bun@1.3.0",
      },
    ]);
  });

  test("a base that is not an ancestor never removes", () => {
    expect(
      mergeKeys({
        base: { value: { old: 1 }, ancestor: false },
        local: { old: 1 },
        next: {},
      }),
    ).toEqual([]);
  });

  test("a key the base never had is never removed", () => {
    expect(
      mergeKeys({
        base: ancestor({ a: 1 }),
        local: { a: 1, mine: true },
        next: { a: 1 },
      }),
    ).toEqual([]);
  });

  test("a dropped object with a local addition loses only the base's keys", () => {
    expect(
      mergeKeys({
        base: ancestor({ vars: { A: "1", B: "2" } }),
        local: { vars: { A: "1", B: "edited", MINE: "x" } },
        next: {},
      }),
    ).toEqual([
      { path: ["vars", "A"], op: "remove", removal: true, local: "1" },
      {
        path: ["vars", "B"],
        op: "conflict",
        removal: true,
        local: "edited",
      },
    ]);
  });

  test("a key the project deleted and next dropped is left alone", () => {
    expect(
      mergeKeys({ base: ancestor({ old: 1 }), local: {}, next: {} }),
    ).toEqual([]);
  });

  test("a dropped value differing only by normalization is removed", () => {
    expect(
      mergeKeys({
        base: ancestor({ dep: "@old/x" }),
        local: { dep: "@old/x" },
        next: {},
        normalize: (text) => text.replaceAll("@old/", "@new/"),
      }).map((c) => c.op),
    ).toEqual(["remove"]);
  });
});

describe("mergeKeyTexts", () => {
  test("merges a JSONC env block edited on both sides", () => {
    const base = WRANGLER;
    const local = setKey(jsonc, base, ["env", "staging", "vars", "MINE"], "1");
    const next = setKey(
      jsonc,
      base,
      ["env", "staging", "vars", "LOG_LEVEL"],
      "info",
    );
    const changes = mergeKeyTexts(jsonc, {
      local,
      next,
      base: { value: base, ancestor: true },
    });
    expect(changes).toEqual([
      {
        path: ["env", "staging", "vars", "LOG_LEVEL"],
        op: "update",
        next: "info",
        local: "debug",
      },
    ]);
  });

  test("null when local does not parse", () => {
    expect(
      mergeKeyTexts(json, { local: "{", next: "{}", base: null }),
    ).toBeNull();
  });
});

/** Either the edit lands exactly (the output parses to `expected`) or it is refused. */
function removedOrRefused(
  editor: KeyEditor,
  text: string,
  path: readonly string[],
  expected: Record<string, unknown>,
): void {
  let out: string;
  try {
    out = editor.apply(text, [removeEdit(path)]);
  } catch (error) {
    expect(error).toBeInstanceOf(KeyEditError);
    return;
  }
  expect(editor.parse(out)).toEqual(expected);
}

describe("every edit is verified", () => {
  const cases: [string, string, string[], Record<string, unknown>][] = [
    [
      "a block comment between a value and its comma",
      '{\n  "a": 1 /* c */,\n  "b": 2\n}\n',
      ["a"],
      { b: 2 },
    ],
    [
      "the last key after a block comment and comma",
      '{\n  "a": 1 /* c */,\n  "b": 2\n}\n',
      ["b"],
      { a: 1 },
    ],
    [
      "comma-first layout, first key",
      '{\n  "a": 1\n  , "b": 2\n}\n',
      ["a"],
      { b: 2 },
    ],
    [
      "comma-first layout, last key",
      '{\n  "a": 1\n  , "b": 2\n}\n',
      ["b"],
      { a: 1 },
    ],
    [
      "a neighbour wrapped in block comments",
      '{\n  /* a */ "a": 1, /* end */\n  "b": 2\n}\n',
      ["b"],
      { a: 1 },
    ],
    [
      "two keys on one line",
      '{\n  "a": 1, "b": 2,\n  "c": 3\n}\n',
      ["b"],
      { a: 1, c: 3 },
    ],
  ];
  test.each(cases)("jsonc: %s", (_name, text, path, expected) => {
    const out = jsonc.apply(text, [removeEdit(path)]);
    expect(jsonc.parse(out)).toEqual(expected);
  });

  test("jsonc keeps a neighbour's block comments when the last key goes", () => {
    const text = '{\n  /* a */ "a": 1, /* end */\n  "b": 2\n}\n';
    expect(removeKey(jsonc, text, ["b"])).toBe(
      '{\n  /* a */ "a": 1 /* end */\n}\n',
    );
  });

  test("jsonc with a duplicated key is refused, not half-edited", () => {
    const text = '{\n  "a": 1,\n  "a": 2\n}\n';
    expect(jsonc.parse(text)).toBeNull();
    expect(() => removeKey(jsonc, text, ["a"])).toThrow(KeyEditError);
  });

  test("removing a YAML anchor an alias still uses is refused", () => {
    const text = "base: &b\n  k: 1\nuse: *b\n";
    removedOrRefused(yaml, text, ["base"], { use: { k: 1 } });
    expect(() => yaml.apply(text, [removeEdit(["base"])])).toThrow(
      KeyEditError,
    );
  });

  test("setting through a scalar is refused", () => {
    expect(() => setKey(jsonc, '{\n  "x": 1\n}\n', ["x", "k"], "v")).toThrow(
      KeyEditError,
    );
  });

  test("an editor whose output drops a neighbour is refused", () => {
    const lossy: KeyEditor = {
      ...json,
      apply: () => "{}\n",
    };
    expect(() =>
      verifying(lossy).apply('{"a":1,"b":2}', [removeEdit(["a"])]),
    ).toThrow(KeyEditError);
    try {
      verifying(lossy).apply('{"a":1,"b":2}', [removeEdit(["a"])]);
    } catch (error) {
      expect(error).toBeInstanceOf(KeyEditError);
      if (error instanceof KeyEditError) {
        expect(error.failure).toBe("unexpected-result");
      }
    }
  });

  test("an editor whose output does not parse is refused", () => {
    const broken: KeyEditor = { ...json, apply: () => "{" };
    expect(() =>
      verifying(broken).apply('{"a":1}', [setEdit(["b"], 2)]),
    ).toThrow(KeyEditError);
  });
});

describe("jsonc layout", () => {
  const HEADER = "/**\n * Worker config\n */\n";

  test("indentation comes from the root's first key, not a header comment", () => {
    const tabbed = `${HEADER}{\n\t"a": 1\n}\n`;
    expect(setKey(jsonc, tabbed, ["b"], { c: 1 })).toBe(
      `${HEADER}{\n\t"a": 1,\n\t"b": {\n\t\t"c": 1\n\t}\n}\n`,
    );
    const four = `${HEADER}{\n    "a": 1\n}\n`;
    expect(setKey(jsonc, four, ["b"], { c: 1 })).toBe(
      `${HEADER}{\n    "a": 1,\n    "b": {\n        "c": 1\n    }\n}\n`,
    );
  });

  test("a per-call layout wins over the file's", () => {
    const out = setKey(
      jsonc,
      '{\n  "a": 1\n}\n',
      ["b"],
      { c: 1 },
      {
        layout: { indent: "\t", eol: EOL.crlf },
      },
    );
    expect(out).toBe(
      '{\r\n\t"a": 1,\r\n\t"b": {\r\n\t\t"c": 1\r\n\t}\r\n}\r\n',
    );
  });

  test("a layout given to selectKeyEditor applies to every edit", () => {
    const editor = selectKeyEditor("jsonc", { layout: { indent: "   " } });
    expect(setKey(editor, "{}", ["a"], { b: 1 })).toBe(
      '{\n   "a": {\n      "b": 1\n   }\n}',
    );
  });
});

describe("comments above a removed key", () => {
  test("env keeps a commented-out entry and a section header", () => {
    const text = "# ==== Database ====\n# API_KEY=real\n# the url\nDB=1\nB=2\n";
    expect(removeKey(env, text, ["DB"])).toBe(
      "# ==== Database ====\n# API_KEY=real\nB=2\n",
    );
  });

  test("jsonc keeps a commented-out entry", () => {
    const text = '{\n  "a": 1,\n  // "old": "keep-me",\n  "b": 2\n}\n';
    expect(removeKey(jsonc, text, ["b"])).toBe(
      '{\n  "a": 1\n  // "old": "keep-me",\n}\n',
    );
  });

  test("with an origin only the comment lines it had go", () => {
    const text = "# mine\n# anbase's\nOLD=1\nB=2\n";
    expect(
      removeKey(env, text, ["OLD"], { origin: "# anbase's\nOLD=1\n" }),
    ).toBe("# mine\nB=2\n");
    const jtext = '{\n  "a": 1,\n  // mine\n  // anbase\'s\n  "old": 1\n}\n';
    expect(
      removeKey(jsonc, jtext, ["old"], {
        origin: '{\n  // anbase\'s\n  "old": 1\n}\n',
      }),
    ).toBe('{\n  "a": 1\n  // mine\n}\n');
  });
});

describe("env and yaml layout", () => {
  test("env rejects a nested path", () => {
    expect(() => setKey(env, "A=1\n", ["A", "B"], "x")).toThrow(KeyEditError);
  });

  test("env keeps CRLF on edited and added lines", () => {
    expect(setKey(env, "A=1\r\nB=2\r\n", ["A"], "9")).toBe("A=9\r\nB=2\r\n");
    expect(setKey(env, "A=1\r\n", ["B"], "2")).toBe("A=1\r\n\r\nB=2\r\n\r\n");
  });

  test("env takes an explicit line ending", () => {
    expect(
      setKey(env, "A=1\n", ["A"], "2", { layout: { eol: EOL.crlf } }),
    ).toBe("A=2\r\n");
  });

  test("yaml keeps CRLF", () => {
    expect(removeKey(yaml, "a: 1\r\nb: 2\r\n", ["a"])).toBe("b: 2\r\n");
  });

  test("yaml takes an indent and a line width", () => {
    const out = setKey(yaml, "a: 1\n", ["b", "c"], "x", {
      layout: { indent: "    " },
    });
    expect(out).toBe("a: 1\nb:\n    c: x\n");
    const long = "word ".repeat(30).trim();
    const folded = setKey(yaml, "a: 1\n", ["b"], long, {
      layout: { lineWidth: 40 },
    });
    expect(folded.split("\n").length).toBeGreaterThan(3);
    expect(readKey(yaml, folded, ["b"])).toBe(long);
  });
});

describe("keyEditorFor", () => {
  test("a caller's format wins over the file name", () => {
    const editor = keyEditorFor("tsconfig.json", { format: "jsonc" });
    const text = '{\n  // strict\n  "strict": true\n}\n';
    expect(editor?.format).toBe("jsonc");
    expect(editor && setKey(editor, text, ["strict"], false)).toBe(
      '{\n  // strict\n  "strict": false\n}\n',
    );
  });

  test("by name, a commented tsconfig.json is strict JSON and refused", () => {
    const editor = keyEditorFor("tsconfig.json");
    expect(editor?.format).toBe("json");
    expect(editor?.parse("{ // c\n}")).toBeNull();
  });
});

describe("aliases, big integers, cycles and unsafe keys", () => {
  test("a removal through a YAML alias that would change a neighbour is refused", () => {
    const text = "a: &x\n  b: 1\n  d: 2\nc: *x\n";
    expect(() => yaml.apply(text, [removeEdit(["a", "b"])])).toThrow(
      KeyEditError,
    );
  });

  test("YAML integers keep every digit through an unrelated edit", () => {
    const text = "id: 1234567890123456789\nz: 1\n";
    expect(removeKey(yaml, text, ["z"])).toBe("id: 1234567890123456789\n");
    expect(readKey(yaml, text, ["z"])).toBe(1);
    expect(readKey(yaml, text, ["id"])).toBe(1234567890123456789n);
  });

  test("a merge over YAML big integers compares them exactly", () => {
    const text = "id: 1234567890123456789\n";
    const next = "id: 1234567890123456790\n";
    const changes = mergeKeyTexts(yaml, {
      local: text,
      next,
      base: { value: text, ancestor: true },
    });
    expect(changes?.map((c) => c.op)).toEqual(["update"]);
    expect(formatKeyValue(changes?.[0]?.next)).toBe("1234567890123456790");
  });

  test("a cyclic YAML document does not parse", () => {
    expect(yaml.parse("a: &x\n  b: *x\n")).toBeNull();
  });

  test.each([
    ["json", '{"a":1}'],
    ["jsonc", '{"a":1}'],
    ["yaml", "a: 1\n"],
  ] as const)(
    "%s refuses a __proto__ path and pollutes nothing",
    (format, text) => {
      const editor = selectKeyEditor(format);
      for (const key of UNSAFE_KEYS) {
        expect(() => setKey(editor, text, [key, "polluted"], "yes")).toThrow(
          KeyEditError,
        );
      }
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    },
  );

  test("a merge whose render has a __proto__ key is refused", () => {
    expect(() =>
      mergeKeyTexts(json, {
        local: '{"a":1}',
        next: '{"a":1,"__proto__":{"polluted":"yes"}}',
        base: null,
      }),
    ).toThrow(KeyEditError);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test("an inherited name such as toString is read as absent", () => {
    expect(readKey(json, '{"a":1}', ["toString"])).toBeUndefined();
    expect(
      mergeKeys({ local: {}, next: { toString: "x" }, base: null }),
    ).toEqual([{ path: ["toString"], op: "add", next: "x" }]);
  });
});

describe("layout defaults and detection", () => {
  test("yaml leaves a long plain value unfolded", () => {
    const long = `${"word ".repeat(30)}end`;
    expect(removeKey(yaml, `a: ${long}\nz: 1\n`, ["z"])).toBe(`a: ${long}\n`);
  });

  test("yaml keeps a 4-space file at 4 spaces", () => {
    expect(setKey(yaml, "a:\n    b: 1\n", ["a", "c"], 2)).toBe(
      "a:\n    b: 1\n    c: 2\n",
    );
  });

  test("json keeps the file's indentation and line ending", () => {
    expect(setKey(json, '{\r\n    "a": 1\r\n}\r\n', ["b"], 2)).toBe(
      '{\r\n    "a": 1,\r\n    "b": 2\r\n}\r\n',
    );
  });

  test("a jsonc indent of another width than the file's re-indents the whole file", () => {
    const text = '{\n  // one\n  "a": {\n    "x": 1\n  }\n}\n';
    expect(
      setKey(jsonc, text, ["b"], { c: 1 }, { layout: { indent: "    " } }),
    ).toBe(
      '{\n    // one\n    "a": {\n        "x": 1\n    },\n    "b": {\n        "c": 1\n    }\n}\n',
    );
  });

  test("keyEditorFor passes a layout to the editor", () => {
    const editor = keyEditorFor("a.jsonc", { layout: { indent: "\t" } });
    if (!editor) throw new Error("no editor");
    expect(setKey(editor, "{}", ["a"], { b: 1 })).toBe(
      '{\n\t"a": {\n\t\t"b": 1\n\t}\n}',
    );
  });

  test("keyEditorFor's serialize wins over package.json's key order", () => {
    const editor = keyEditorFor("package.json", {
      serialize: (tree) => JSON.stringify(tree),
    });
    if (!editor) throw new Error("no editor");
    expect(setKey(editor, '{"version":"1"}', ["name"], "a")).toBe(
      '{"version":"1","name":"a"}',
    );
  });

  test("an editor-level layout applies to env and yaml", () => {
    const crlfEnv = selectKeyEditor("env", { layout: { eol: EOL.crlf } });
    expect(setKey(crlfEnv, "A=1\n", ["A"], "2")).toBe("A=2\r\n");
    const wideYaml = selectKeyEditor("yaml", { layout: { indent: "    " } });
    expect(setKey(wideYaml, "a: 1\n", ["b", "c"], 1)).toBe(
      "a: 1\nb:\n    c: 1\n",
    );
  });
});

describe("YAML keys that are not strings", () => {
  test("an integer key is edited in place, never added again as a string", () => {
    const text = "responses:\n  200: old\n  404: nf\n";
    expect(setKey(yaml, text, ["responses", "200"], "new")).toBe(
      "responses:\n  200: new\n  404: nf\n",
    );
    expect(removeKey(yaml, text, ["responses", "404"])).toBe(
      "responses:\n  200: old\n",
    );
  });

  test("a boolean key is matched by its name", () => {
    expect(setKey(yaml, "flags:\n  true: 1\n", ["flags", "true"], 2)).toBe(
      "flags:\n  true: 2\n",
    );
  });

  test("two keys naming the same tree key do not parse", () => {
    expect(yaml.parse('a:\n  200: x\n  "200": y\n')).toBeNull();
  });
});

describe("small value cases", () => {
  test("a YAML set takes a bigint that fits a number", () => {
    expect(setKey(yaml, "a: 1\n", ["a"], 5n)).toBe("a: 5\n");
  });

  test("a bigint never equals a look-alike object or string", () => {
    const big = 12345678901234567890n;
    expect(sameValue(big, { $bigint: big.toString() })).toBe(false);
    expect(sameValue(big, `${big}`)).toBe(false);
    expect(sameValue({ a: big }, { a: big })).toBe(true);
    expect(
      mergeKeys({
        local: { a: { $bigint: big.toString() } },
        next: { a: big },
        base: null,
      }).map((c) => c.op),
    ).toEqual(["conflict"]);
  });

  test("an env key named __proto__ stays an own key", () => {
    const tree = env.parse("__proto__=1\nB=2\n");
    expect(Object.keys(tree ?? {})).toEqual(["__proto__", "B"]);
    expect(Object.getPrototypeOf(tree)).toBe(Object.prototype);
  });

  test("a json editor-level layout is used", () => {
    const tabbed = selectKeyEditor("json", { layout: { indent: "\t" } });
    expect(setKey(tabbed, '{\n  "a": 1\n}\n', ["b"], 2)).toBe(
      '{\n\t"a": 1,\n\t"b": 2\n}\n',
    );
  });
});

describe("KeyEditor.layout re-lays out a whole document", () => {
  test("jsonc re-indents every line, comments included, and keeps the tokens", () => {
    const text =
      '{\n  // entry\n  "a": {\n    "b": [1, 2]\n  },\n  "c": 1.0\n}\n';
    expect(jsonc.layout(text, { indent: "\t" })).toBe(
      '{\n\t// entry\n\t"a": {\n\t\t"b": [1, 2]\n\t},\n\t"c": 1.0\n}\n',
    );
  });

  test("json from tabs to four spaces and CRLF", () => {
    expect(
      json.layout('{\n\t"a": {\n\t\t"b": 1\n\t}\n}\n', {
        indent: "    ",
        eol: "\r\n",
      }),
    ).toBe('{\r\n    "a": {\r\n        "b": 1\r\n    }\r\n}\r\n');
  });

  test("a document with no indented key keeps its text", () => {
    expect(json.layout('{"a":1}\n', { indent: "\t" })).toBe('{"a":1}\n');
  });

  test("env only changes line endings", () => {
    expect(env.layout("# A\nA=1\n", { eol: "\r\n", indent: "\t" })).toBe(
      "# A\r\nA=1\r\n",
    );
  });

  test("yaml re-indents, keeps comments, and keeps CRLF unless told otherwise", () => {
    expect(yaml.layout("# top\r\na:\r\n  b: 1\r\n", { indent: "    " })).toBe(
      "# top\r\na:\r\n    b: 1\r\n",
    );
  });

  test("with no field set, the text is returned as it is", () => {
    const text = '{\n  "a": 1\n}\n';
    expect(jsonc.layout(text, {})).toBe(text);
  });

  test("text that is not the format is refused", () => {
    expect(() => json.layout("{ nope", { indent: "\t" })).toThrow(KeyEditError);
  });
});
