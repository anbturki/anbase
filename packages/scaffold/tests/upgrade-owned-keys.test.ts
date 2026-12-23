import { describe, expect, test } from "bun:test";
import { removeKey, selectKeyEditor } from "../src";
import { mergeOwnedKeys } from "../src/upgrade-owned-keys";

const JSONC_BASE = `{
  "name": "app",
  "env": {
    "dev": {
      "main": "a"
    }
  }
}
`;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

interface Case {
  path: string;
  base: string;
  local: string;
  next: string;
  merged: string;
  commentOnly: string;
}

const CASES: Case[] = [
  {
    path: "wrangler.jsonc",
    base: JSONC_BASE,
    local: JSONC_BASE.replace(
      '"main": "a"',
      '"main": "a",\n      // mine\n      "routes": "r"',
    ),
    next: JSONC_BASE.replace(
      '"main": "a"',
      '"main": "a",\n      "services": "s"',
    ),
    merged: JSONC_BASE.replace(
      '"main": "a"',
      '"main": "a",\n      "services": "s",\n      // mine\n      "routes": "r"',
    ),
    commentOnly: JSONC_BASE.replace(
      '"name": "app"',
      '// the app\n  "name": "app"',
    ),
  },
  {
    path: "config.json",
    base: json({ a: 1, b: 2 }),
    local: json({ a: 5, b: 2 }),
    next: json({ a: 1, b: 2, c: 3 }),
    merged: json({ a: 5, b: 2, c: 3 }),
    commentOnly: json({ a: 1, b: 2 }).replace("{\n", "{\n\n"),
  },
  {
    path: ".env.example",
    base: "A=1\nB=2\n",
    local: "A=9\nB=2\n",
    next: "A=1\nB=2\nC=3\n",
    merged: "A=9\nB=2\nC=3\n",
    commentOnly: "# the app\nA=1\nB=2\n",
  },
  {
    path: "compose.yaml",
    base: "a: 1\nb: 2\n",
    local: "a: 5\nb: 2\n",
    next: "a: 1\nb: 2\nc: 3\n",
    merged: "a: 5\nb: 2\nc: 3\n",
    commentOnly: "a: 1 # one\nb: 2\n",
  },
];

describe("mergeOwnedKeys", () => {
  test.each(CASES)("$path: different keys changed on each side merge", (c) => {
    expect(
      mergeOwnedKeys(c.path, { local: c.local, base: c.base, next: c.next }),
    ).toBe(c.merged);
  });

  test.each(CASES)(
    "$path: a template change outside key values (a comment) leaves the line conflict",
    (c) => {
      expect(
        mergeOwnedKeys(c.path, {
          local: c.local,
          base: c.base,
          next: c.commentOnly,
        }),
      ).toBeNull();
    },
  );

  test("json: a template that only reorders keys leaves the line conflict", () => {
    expect(
      mergeOwnedKeys("config.json", {
        local: json({ a: 5, b: 2 }),
        base: json({ a: 1, b: 2 }),
        next: json({ b: 2, a: 1 }),
      }),
    ).toBeNull();
  });

  test("the same key changed differently on both sides stays a conflict", () => {
    const local = JSONC_BASE.replace('"main": "a"', '"main": "b"');
    const next = JSONC_BASE.replace('"main": "a"', '"main": "c"');
    expect(
      mergeOwnedKeys("wrangler.jsonc", { local, base: JSONC_BASE, next }),
    ).toBeNull();
  });

  test("a text file, or one that does not parse, is left to the line merge", () => {
    expect(
      mergeOwnedKeys("next.config.ts", { local: "a", base: "b", next: "c" }),
    ).toBeNull();
    expect(
      mergeOwnedKeys("wrangler.jsonc", {
        local: "{ nope",
        base: JSONC_BASE,
        next: JSONC_BASE,
      }),
    ).toBeNull();
    expect(
      mergeOwnedKeys(
        "wrangler.jsonc",
        {
          local: JSONC_BASE,
          base: JSONC_BASE,
          next: JSONC_BASE.replace('"a"', '"b"'),
        },
        { format: "text" },
      ),
    ).toBeNull();
  });
});

const crlf = (text: string) => text.replaceAll("\n", "\r\n");
const JC = `{\n  // top\n  "name": "app",\n  "vars": {\n    "A": "1"\n  }\n}\n`;
const WRANGLER_ENV = `{\n  "name": "x",\n  "env": {\n    "staging": {\n      "name": "x-stg",\n      "main": "a"\n    }\n  }\n}\n`;

// [name, path, base, local, next, expected (null: the line conflict stands)]
const TABLE: [string, string, string, string, string, string | null][] = [
  // An object the template removed while the project added a key inside it.
  [
    "jsonc: template drops env.staging, project added env.staging.vars",
    "w.jsonc",
    WRANGLER_ENV,
    WRANGLER_ENV.replace(
      '"main": "a"',
      '"main": "a",\n      "vars": { "K": "v" }',
    ).replace('"name": "x",', '"name": "y",'),
    '{\n  "name": "x",\n  "env": {}\n}\n',
    null,
  ],
  [
    "json: template drops an object, project added a child",
    "a.json",
    json({ a: 1, o: { x: 1 } }),
    json({ a: 1, o: { x: 1, y: 2 } }),
    json({ a: 1 }),
    null,
  ],
  // A comment the project wrote on a key the template removes.
  [
    "yaml: project comment above a removed key",
    "c.yaml",
    "a: 1\nb: 2\nc: 3\n",
    "a: 5\n# keep: why b\nb: 2\nc: 3\n",
    "a: 1\nc: 3\n",
    null,
  ],
  [
    "yaml: project trailing comment on a removed key",
    "c.yaml",
    "a: 1\nb: 2\nc: 3\n",
    "a: 5\nb: 2 # mine\nc: 3\n",
    "a: 1\nc: 3\n",
    null,
  ],
  [
    "jsonc: project trailing comment on a removed key",
    "w.jsonc",
    '{\n  "a": 1,\n  "b": 2,\n  "c": 3\n}\n',
    '{\n  "a": 5,\n  "b": 2, // mine\n  "c": 3\n}\n',
    '{\n  "a": 1,\n  "c": 3\n}\n',
    null,
  ],
  [
    "env: an anbase comment goes with its removed key",
    ".env",
    "A=1\n# b\nB=2\n",
    "A=9\n# b\nB=2\n",
    "A=1\n",
    "A=9\n",
  ],
  // Line endings.
  [
    "jsonc: CRLF on every side",
    "w.jsonc",
    crlf(JC),
    crlf(JC.replace('"name": "app"', '"name": "mine"')),
    crlf(JC.replace('"A": "1"', '"A": "1",\n    "B": "2"')),
    crlf(
      JC.replace('"name": "app"', '"name": "mine"').replace(
        '"A": "1"',
        '"A": "1",\n    "B": "2"',
      ),
    ),
  ],
  [
    "json: CRLF on every side",
    "a.json",
    crlf(json({ a: 1, b: 2 })),
    crlf(json({ a: 5, b: 2 })),
    crlf(json({ a: 1, b: 2, c: 3 })),
    crlf(json({ a: 5, b: 2, c: 3 })),
  ],
  [
    "env: CRLF on every side",
    ".env",
    "A=1\r\nB=2\r\n",
    "A=9\r\nB=2\r\n",
    "A=1\r\nB=2\r\nC=3\r\n",
    "A=9\r\nB=2\r\nC=3\r\n",
  ],
  [
    "yaml: CRLF on every side",
    "c.yaml",
    "a: 1\r\nb: 2\r\n",
    "a: 5\r\nb: 2\r\n",
    "a: 1\r\nb: 2\r\nc: 3\r\n",
    "a: 5\r\nb: 2\r\nc: 3\r\n",
  ],
  // YAML anchors.
  [
    "yaml: template edits an anchored map",
    "c.yaml",
    "x: &a\n  p: 1\ny: *a\nz: 1\n",
    "x: &a\n  p: 1\ny: *a\nz: 2\n",
    "x: &a\n  p: 2\ny: *a\nz: 1\n",
    null,
  ],
  [
    "yaml: project alias kept, template adds a key",
    "c.yaml",
    "x: &a 1\ny: *a\nz: 1\n",
    "x: &a 1\ny: *a\nz: 2\n",
    "x: &a 1\ny: *a\nz: 1\nw: 3\n",
    "x: &a 1\ny: *a\nz: 2\nw: 3\n",
  ],
  [
    "yaml: merge key <<",
    "c.yaml",
    "d: &d\n  p: 1\ne:\n  <<: *d\n  q: 1\n",
    "d: &d\n  p: 1\ne:\n  <<: *d\n  q: 2\n",
    "d: &d\n  p: 2\ne:\n  <<: *d\n  q: 1\n",
    null,
  ],
  // env duplicates.
  [
    "env: a duplicated key edits its last line",
    ".env",
    "A=1\nB=2\nA=3\n",
    "A=1\nB=5\nA=3\n",
    "A=1\nB=2\nA=4\n",
    "A=1\nB=5\nA=4\n",
  ],
  [
    "env: template adds a duplicate",
    ".env",
    "A=1\nB=2\n",
    "A=1\nB=5\n",
    "A=1\nB=2\nA=4\n",
    null,
  ],
  // Arrays.
  [
    "json: both sides change one array",
    "a.json",
    json({ a: [1, 2] }),
    json({ a: [1, 2, 3] }),
    json({ a: [1, 2, 4] }),
    null,
  ],
  [
    "json: template changes an array, project another key",
    "a.json",
    json({ a: [1, 2], b: 1 }),
    json({ a: [1, 2], b: 2 }),
    json({ a: [1, 2, 4], b: 1 }),
    json({ a: [1, 2, 4], b: 2 }),
  ],
  // Deletes.
  [
    "json: both sides delete one key",
    "a.json",
    json({ a: 1, b: 2, c: 3 }),
    json({ a: 1, c: 3 }),
    json({ a: 1, c: 3 }),
    json({ a: 1, c: 3 }),
  ],
  [
    "json: each side deletes a different key",
    "a.json",
    json({ a: 1, b: 2, c: 3 }),
    json({ a: 1, c: 3 }),
    json({ a: 1, b: 2 }),
    json({ a: 1 }),
  ],
  [
    "json: project deletes a key the template edits",
    "a.json",
    json({ a: 1, b: 2 }),
    json({ a: 1 }),
    json({ a: 1, b: 3 }),
    null,
  ],
  [
    "json: template deletes a key the project edited",
    "a.json",
    json({ a: 1, b: 2 }),
    json({ a: 1, b: 5 }),
    json({ a: 1 }),
    null,
  ],
  // Reformat and reorder.
  [
    "json: template reindents",
    "a.json",
    json({ a: 1, b: 2 }),
    json({ a: 5, b: 2 }),
    `${JSON.stringify({ a: 1, b: 2 }, null, 4)}\n`,
    null,
  ],
  [
    "jsonc: template adds a trailing comma",
    "w.jsonc",
    JC,
    JC.replace('"1"', '"2"'),
    JC.replace('"A": "1"\n', '"A": "1",\n'),
    null,
  ],
  [
    "jsonc: template moves a comment",
    "w.jsonc",
    JC,
    JC.replace('"1"', '"2"'),
    JC.replace("  // top\n", "").replace(
      '"name": "app",',
      '"name": "app", // top',
    ),
    null,
  ],
  [
    "env: template reorders",
    ".env",
    "A=1\nB=2\n",
    "A=9\nB=2\n",
    "B=2\nA=1\n",
    null,
  ],
  [
    "env: template adds a blank line",
    ".env",
    "A=1\nB=2\n",
    "A=9\nB=2\n",
    "A=1\n\nB=2\n",
    null,
  ],
  [
    "yaml: template reorders",
    "c.yaml",
    "a: 1\nb: 2\n",
    "a: 5\nb: 2\n",
    "b: 2\na: 1\n",
    null,
  ],
  [
    "yaml: template changes flow style",
    "c.yaml",
    "a: 1\nb: [1, 2]\n",
    "a: 5\nb: [1, 2]\n",
    "a: 1\nb:\n  - 1\n  - 2\n",
    null,
  ],
  [
    "yaml: template requotes",
    "c.yaml",
    "a: 1\nb: x\n",
    "a: 5\nb: x\n",
    'a: 1\nb: "x"\n',
    null,
  ],
];

describe("mergeOwnedKeys cases", () => {
  test.each(TABLE)("%s", (_name, path, base, local, next, expected) => {
    expect(mergeOwnedKeys(path, { base, local, next })).toBe(expected);
  });
});

describe("jsonc removal of an object's last key", () => {
  const jsonc = selectKeyEditor("jsonc");

  test("leaves {}, as a formatter would", () => {
    const text = '{\n  "env": {\n    "dev": {\n      "r2": []\n    }\n  }\n}\n';
    expect(removeKey(jsonc, text, ["env", "dev", "r2"])).toBe(
      '{\n  "env": {\n    "dev": {}\n  }\n}\n',
    );
  });

  test("keeps an object that still holds a comment", () => {
    const text = '{\n  "dev": {\n    // keep me\n    "r2": []\n  }\n}\n';
    const out = removeKey(jsonc, text, ["dev", "r2"], {
      origin: '{\n  "dev": {\n    "r2": []\n  }\n}\n',
    });
    expect(out).toContain("// keep me");
  });
});
