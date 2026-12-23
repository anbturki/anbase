import { describe, expect, test } from "bun:test";
import {
  createGitMerger,
  KeyEditError,
  type NewKeyPlacement,
  NO_RESOLUTIONS,
  type PatchBase,
  selectKeyEditor,
  selectPatchAdapter,
  setKey,
} from "../src";
import { verifying } from "../src/edit/verify";
import { layoutWarning } from "../src/file-layout";
import { mergeOwnedKeys } from "../src/upgrade-owned-keys";

const merger = createGitMerger();
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

function plan(
  path: string,
  sides: { local: string; next: string; base: string },
  newKeys?: NewKeyPlacement,
) {
  const base: PatchBase = { source: "stored", text: sides.base };
  return selectPatchAdapter(path, { newKeys }).plan({
    path,
    local: sides.local,
    next: sides.next,
    base,
    toScope: (text) => text,
    merger,
    resolutions: NO_RESOLUTIONS,
  });
}

describe("upgrade key merge places a new key where the render has it", () => {
  const flat = {
    base: json({ a: 1, c: 3 }),
    next: json({ a: 1, b: 2, c: 3 }),
    local: json({ a: 1, c: 3, mine: 9 }),
  };

  test("a key the template added mid-object lands after its render predecessor", async () => {
    const outcome = await plan("config.json", flat);
    expect(outcome.status).toBe("patch");
    expect(outcome.write).toBe(json({ a: 1, b: 2, c: 3, mine: 9 }));
  });

  test("newKeys: end keeps the earlier behaviour, the key at the end of its object", async () => {
    const outcome = await plan("config.json", flat, "end");
    expect(outcome.write).toBe(json({ a: 1, c: 3, mine: 9, b: 2 }));
  });

  test("nested objects in JSONC: the key goes into its own object, after its predecessor, comments kept", async () => {
    const base =
      '{\n  "name": "api",\n  "env": {\n    "dev": {\n      // entry\n      "main": "a",\n      "vars": {}\n    }\n  }\n}\n';
    const next = base.replace(
      '"main": "a",\n',
      '"main": "a",\n      "services": [],\n',
    );
    const local = base.replace(
      '"vars": {}\n',
      '"vars": {},\n      // ours\n      "routes": []\n',
    );
    const outcome = await plan("wrangler.jsonc", { base, next, local });
    expect(outcome.status).toBe("patch");
    expect(outcome.write).toBe(
      '{\n  "name": "api",\n  "env": {\n    "dev": {\n      // entry\n      "main": "a",\n      "services": [],\n      "vars": {},\n      // ours\n      "routes": []\n    }\n  }\n}\n',
    );
  });

  test("a new first key goes before the first sibling the project has", async () => {
    const outcome = await plan("config.json", {
      base: json({ b: 2 }),
      next: json({ a: 1, b: 2 }),
      local: json({ b: 2, mine: 9 }),
    });
    expect(outcome.write).toBe(json({ a: 1, b: 2, mine: 9 }));
  });

  test("with the render predecessor deleted by the project, the key follows the nearest one still there", async () => {
    const outcome = await plan("config.json", {
      base: json({ a: 1, b: 2, d: 4 }),
      next: json({ a: 1, b: 2, c: 3, d: 4 }),
      local: json({ a: 1, d: 4, mine: 9 }),
    });
    expect(outcome.changes.map((c) => [c.path.join("."), c.op])).toEqual([
      ["c", "add"],
    ]);
    expect(outcome.write).toBe(json({ a: 1, c: 3, d: 4, mine: 9 }));
  });

  test("a key the render removed goes, and a new key takes its render place, not the removed key's", async () => {
    const outcome = await plan("config.json", {
      base: json({ a: 1, old: 0, z: 26 }),
      next: json({ a: 1, fresh: 2, z: 26 }),
      local: json({ a: 1, old: 0, z: 26, mine: 9 }),
    });
    expect(outcome.changes.map((c) => [c.path.join("."), c.op])).toEqual([
      ["fresh", "add"],
      ["old", "remove"],
    ]);
    expect(outcome.write).toBe(json({ a: 1, fresh: 2, z: 26, mine: 9 }));
  });

  test("a project-edited key the render removed is a conflict, never removed, and the new key is still placed", async () => {
    const outcome = await plan("config.json", {
      base: json({ a: 1, old: 0 }),
      next: json({ a: 1, fresh: 2 }),
      local: json({ a: 1, old: 5 }),
    });
    expect(outcome.status).toBe("conflict");
    expect(outcome.blocked).toBe(true);
    expect(outcome.write).toBe(json({ a: 1, fresh: 2, old: 5 }));
  });

  test("YAML: a service key mid-map lands after its predecessor", async () => {
    const base = "services:\n  api:\n    image: a\n    ports: []\n";
    const next =
      "services:\n  api:\n    image: a\n    env_file: .env\n    ports: []\n";
    const local =
      "services:\n  api:\n    image: a\n    ports: []\n    # ours\n    restart: always\n";
    const outcome = await plan("compose.yaml", { base, next, local });
    expect(outcome.write).toBe(
      "services:\n  api:\n    image: a\n    env_file: .env\n    ports: []\n    # ours\n    restart: always\n",
    );
  });

  test(".env: a key mid-file lands after its predecessor, with the blank lines the render puts around it", async () => {
    const base = "# API\nAPI_URL=x\n\n# Database\nDATABASE_URL=y\n";
    const next =
      "# API\nAPI_URL=x\n\n# Role password\nROLE_PASSWORD=p\n\n# Database\nDATABASE_URL=y\n";
    const local =
      "# API\nAPI_URL=https://api\n\n# Database\nDATABASE_URL=y\nMINE=1\n";
    const outcome = await plan(".env.example", { base, next, local });
    expect(outcome.write).toBe(
      "# API\nAPI_URL=https://api\n\n# Role password\nROLE_PASSWORD=p\n\n# Database\nDATABASE_URL=y\nMINE=1\n",
    );
  });
});

describe("owned-file key retry", () => {
  test("a new key follows the nearest render predecessor the project kept", () => {
    const base = '{\n  "a": 1,\n  "b": 2,\n  "d": 4\n}\n';
    const next = '{\n  "a": 1,\n  "b": 2,\n  "c": 3,\n  "d": 4\n}\n';
    const local = '{\n  "a": 1,\n  "d": 4,\n  // ours\n  "mine": 9\n}\n';
    expect(mergeOwnedKeys("wrangler.jsonc", { base, next, local })).toBe(
      '{\n  "a": 1,\n  "c": 3,\n  "d": 4,\n  // ours\n  "mine": 9\n}\n',
    );
  });

  test("newKeys: end appends, so a template key added mid-object no longer replays and the line conflict stands", () => {
    const base = '{\n  "a": 1,\n  "d": 4\n}\n';
    const next = '{\n  "a": 1,\n  "c": 3,\n  "d": 4\n}\n';
    const local = '{\n  "a": 1,\n  "d": 4,\n  "mine": 9\n}\n';
    const sides = { base, next, local };
    expect(mergeOwnedKeys("wrangler.jsonc", sides)).not.toBeNull();
    expect(
      mergeOwnedKeys("wrangler.jsonc", sides, { newKeys: "end" }),
    ).toBeNull();
  });
});

describe("a comment ending a line stays on its key's line", () => {
  const withVars = (text: string) =>
    text.replace('"src/index.ts"\n', '"src/index.ts",\n  "vars": {}\n');

  test.each([
    ["//", "// worker name"],
    ["/* */", "/* worker name */"],
  ])(
    "a key placed after a property whose line ends with a %s comment goes below it",
    async (_kind, comment) => {
      const base = `{\n  "name": "x", ${comment}\n  "main": "src/index.ts"\n}\n`;
      const next = base.replace(
        `${comment}\n`,
        `${comment}\n  "compatibility_date": "2026-01-01",\n`,
      );
      const outcome = await plan("wrangler.jsonc", {
        base,
        next,
        local: withVars(base),
      });
      expect(outcome.write).toBe(
        `{\n  "name": "x", ${comment}\n  "compatibility_date": "2026-01-01",\n  "main": "src/index.ts",\n  "vars": {}\n}\n`,
      );
    },
  );

  test("a key placed before a sibling keeps the comment of the project key above it", async () => {
    const base =
      '{\n  "name": "x", // worker name\n  "main": "src/index.ts"\n}\n';
    const local = base.replace('"name"', '"mine": 1, // mine\n  "name"');
    const next = base.replace("{\n", '{\n  "$schema": "s",\n');
    const outcome = await plan("wrangler.jsonc", { base, next, local });
    expect(outcome.write).toBe(
      '{\n  "mine": 1, // mine\n  "$schema": "s",\n  "name": "x", // worker name\n  "main": "src/index.ts"\n}\n',
    );
  });

  test("a comment after the opening brace stays there", async () => {
    const base = '{ // the worker\n  "name": "x"\n}\n';
    const next = '{ // the worker\n  "$schema": "s",\n  "name": "x"\n}\n';
    const outcome = await plan("wrangler.jsonc", {
      base,
      next,
      local: base.replace('"x"\n', '"x",\n  "mine": 1\n'),
    });
    expect(outcome.write).toBe(
      '{ // the worker\n  "$schema": "s",\n  "name": "x",\n  "mine": 1\n}\n',
    );
  });

  test("a key after the last property, which has no comma, gives it one before its comment", async () => {
    const base = '{\n  "name": "x" // last\n}\n';
    const next = '{\n  "name": "x",\n  "main": "m"\n}\n';
    const outcome = await plan("wrangler.jsonc", { base, next, local: base });
    expect(outcome.write).toBe('{\n  "name": "x", // last\n  "main": "m"\n}\n');
  });

  test("an editor output that moves a comment to another key is refused", () => {
    const jsonc = selectKeyEditor("jsonc");
    const moving = verifying({
      ...jsonc,
      apply: () => '{\n  "a": 1,\n  "n": 0, // a\n}\n',
    });
    expect(() =>
      moving.apply('{\n  "a": 1, // a\n}\n', [
        { kind: "set", path: ["n"], value: 0 },
      ]),
    ).toThrow("produced other keys than intended");
  });
});

describe("newKeys: end writes what the upgrade wrote before render placement", () => {
  test(".env", async () => {
    const outcome = await plan(
      ".env.example",
      { base: "A=1\n", local: "export A=1\n", next: "A=3\nB=2\n" },
      "end",
    );
    expect(outcome.write).toBe("export A=3\n\nB=2\n\n");
  });

  test("YAML", async () => {
    const base = "services:\n  api:\n    image: a\n    ports: []\n";
    const next =
      "services:\n  api:\n    image: a\n    env_file: .env\n    ports: []\n";
    const outcome = await plan(
      "compose.yaml",
      { base, next, local: base },
      "end",
    );
    expect(outcome.write).toBe(
      "services:\n  api:\n    image: a\n    ports: []\n    env_file: .env\n",
    );
  });
});

describe("placement follows the render's text order", () => {
  test("an integer-like key JavaScript would sort first keeps its render place", async () => {
    const base = '{\n  "b": 1,\n  "a": 2\n}\n';
    const next = '{\n  "b": 1,\n  "10": 5,\n  "a": 2\n}\n';
    const local = '{\n  "b": 1,\n  "a": 2,\n  "mine": 0\n}\n';
    const outcome = await plan("wrangler.jsonc", { base, next, local });
    expect(outcome.write).toBe(
      '{\n  "b": 1,\n  "10": 5,\n  "a": 2,\n  "mine": 0\n}\n',
    );
  });
});

describe("comment edge cases in a JSONC insert", () => {
  const jsonc = selectKeyEditor("jsonc");

  test("a block comment running over several lines stays with its key", () => {
    const text = '{\n  "a": 1, /* c\n  more */\n  "b": 2\n}\n';
    expect(setKey(jsonc, text, ["z"], 1, { position: { after: "a" } })).toBe(
      '{\n  "a": 1, /* c\n  more */\n  "z": 1,\n  "b": 2\n}\n',
    );
  });

  test("the same after a last property with no comma", () => {
    expect(setKey(jsonc, '{\n  "a": 1 /* c\n  more */\n}\n', ["z"], 1)).toBe(
      '{\n  "a": 1, /* c\n  more */\n  "z": 1\n}\n',
    );
  });

  test("comma-first style: the new key comes on its own comma line", () => {
    const text = '{\n  "a": 1 // c\n  , "b": 2\n}\n';
    expect(setKey(jsonc, text, ["z"], 1, { position: { after: "a" } })).toBe(
      '{\n  "a": 1 // c\n  , "z": 1\n  , "b": 2\n}\n',
    );
  });

  test("a missing parent object is created after the commented last key", () => {
    const text = '{\n  "a": 1, // c\n  "b": 2 // d\n}\n';
    expect(setKey(jsonc, text, ["n", "x"], 1)).toBe(
      '{\n  "a": 1, // c\n  "b": 2, // d\n  "n": {\n    "x": 1\n  }\n}\n',
    );
  });

  test("an anchor on the opening brace's line takes the next key's indent", () => {
    const text = '{ "a": 1, // c\n  "b": 2\n}\n';
    expect(setKey(jsonc, text, ["z"], 1, { position: { after: "a" } })).toBe(
      '{ "a": 1, // c\n  "z": 1,\n  "b": 2\n}\n',
    );
  });
});

describe("layoutWarning", () => {
  const failed = (format: "json" | "yaml") =>
    new KeyEditError(format, "edit-failed");

  test("names the YAML space rule only for a YAML file", () => {
    expect(layoutWarning("a.json", {}, failed("json"))).toBe(
      "a.json: its configured layout could not be applied to a json file (edit-failed), so it was written as the module produced it.",
    );
    expect(layoutWarning("a.yaml", {}, failed("yaml"))).toContain(
      "(edit-failed; YAML takes a space indent only)",
    );
  });
});
