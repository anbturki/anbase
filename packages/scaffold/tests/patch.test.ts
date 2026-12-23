import { describe, expect, test } from "bun:test";
import {
  createGitMerger,
  type FileResolutions,
  formatKeyPath,
  NO_RESOLUTIONS,
  type PatchBase,
  type PatchFormat,
  patchFormatOf,
  rescope,
  selectKeyEditor,
  selectPatchAdapter,
} from "../src";

const merger = createGitMerger();
const yaml = selectKeyEditor("yaml");
const same = (text: string) => text;

function plan(
  path: string,
  local: string,
  next: string,
  base: PatchBase | null = null,
  toScope = same,
  resolutions: FileResolutions = NO_RESOLUTIONS,
) {
  return selectPatchAdapter(path).plan({
    path,
    local,
    next,
    base,
    toScope,
    merger,
    resolutions,
  });
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

describe("patchFormatOf", () => {
  const cases: [string, PatchFormat][] = [
    ["packages/shared/package.json", "json"],
    [".env.example", "env"],
    ["compose.yaml", "yaml"],
    ["apps/backend/wrangler.jsonc", "jsonc"],
    ["apps/client/next.config.ts", "text"],
  ];
  test.each(cases)("%s reads as %s", (path, format) => {
    expect(patchFormatOf(path)).toBe(format);
  });
});

describe("formatKeyPath", () => {
  test("brackets a segment that is not an identifier", () => {
    expect(formatKeyPath(["exports", "./sent-links"])).toBe(
      'exports["./sent-links"]',
    );
    expect(formatKeyPath(["scripts", "dev"])).toBe("scripts.dev");
  });
});

describe("package.json", () => {
  const PATH = "packages/shared/package.json";
  const local = json({
    name: "@p/shared",
    version: "1.2.0",
    exports: { ".": "./index.ts" },
    dependencies: { zod: "^4.0.0" },
  });

  test("a key the render adds is applied, keeping every local key", async () => {
    const next = json({
      name: "@p/shared",
      exports: { ".": "./index.ts", "./sent-links": "./sent-links/index.ts" },
    });
    const outcome = await plan(PATH, local, next);
    expect(outcome.status).toBe("patch");
    expect(outcome.changes).toEqual([
      {
        path: ["exports", "./sent-links"],
        op: "add",
        next: "./sent-links/index.ts",
      },
    ]);
    expect(JSON.parse(outcome.write ?? "")).toEqual({
      name: "@p/shared",
      version: "1.2.0",
      exports: { ".": "./index.ts", "./sent-links": "./sent-links/index.ts" },
      dependencies: { zod: "^4.0.0" },
    });
  });

  test("a differing value with no base is a conflict; the safe keys are still prepared", async () => {
    const next = json({
      name: "@p/shared",
      version: "0.0.0",
      scripts: { typecheck: "tsc --noEmit" },
    });
    const outcome = await plan(PATH, local, next);
    expect(outcome.status).toBe("conflict");
    expect(outcome.changes).toEqual([
      { path: ["version"], op: "conflict", next: "0.0.0", local: "1.2.0" },
      {
        path: ["scripts"],
        op: "add",
        next: { typecheck: "tsc --noEmit" },
      },
    ]);
    expect(JSON.parse(outcome.write ?? "").version).toBe("1.2.0");
    expect(JSON.parse(outcome.write ?? "").scripts).toEqual({
      typecheck: "tsc --noEmit",
    });
  });

  test("a local value equal to the recorded-answers render is updated", async () => {
    const before = json({ name: "@p/shared", version: "1.2.0" });
    const next = json({ name: "@p/shared", version: "2.0.0" });
    const outcome = await plan(PATH, local, next, {
      source: "recorded-answers",
      text: before,
    });
    expect(outcome.status).toBe("patch");
    expect(outcome.changes[0]?.op).toBe("update");
  });

  test("a stored ancestor equal to the render keeps a local edit", async () => {
    const next = json({ name: "@p/shared", version: "0.0.0" });
    const outcome = await plan(PATH, local, next, {
      source: "stored",
      text: next,
    });
    expect(outcome.status).toBe("unchanged");
  });

  test("a key the project deleted since the stored ancestor stays deleted", async () => {
    const next = json({ name: "@p/shared", private: true });
    const outcome = await plan(PATH, local, next, {
      source: "stored",
      text: next,
    });
    expect(outcome).toEqual({
      status: "unchanged",
      changes: [],
      blocked: false,
    });
  });

  test("a key deleted since the stored ancestor whose template value changed is a conflict", async () => {
    const outcome = await plan(
      PATH,
      local,
      json({ name: "@p/shared", private: false }),
      {
        source: "stored",
        text: json({ name: "@p/shared", private: true }),
      },
    );
    expect(outcome.status).toBe("conflict");
    expect(outcome.changes).toEqual([
      { path: ["private"], op: "conflict", next: false },
    ]);
  });

  test("a missing key with only a recorded-answers base is still added", async () => {
    const outcome = await plan(
      PATH,
      local,
      json({ name: "@p/shared", private: true }),
      {
        source: "recorded-answers",
        text: json({ name: "@p/shared", private: false }),
      },
    );
    expect(outcome.changes[0]?.op).toBe("add");
  });

  test("a value differing only in the migrated scope is updated", async () => {
    const next = json({ name: "@n/shared" });
    const outcome = await plan(PATH, local, next, null, (text) =>
      rescope(text, "@p", "@n"),
    );
    expect(outcome.changes).toEqual([
      { path: ["name"], op: "update", next: "@n/shared", local: "@p/shared" },
    ]);
  });

  test("keys are written in package.json order", async () => {
    const next = json({ name: "@p/shared", private: true });
    const outcome = await plan(PATH, local, next);
    expect(Object.keys(JSON.parse(outcome.write ?? ""))).toEqual([
      "name",
      "version",
      "private",
      "exports",
      "dependencies",
    ]);
  });
});

describe(".env.example", () => {
  const PATH = ".env.example";
  const local = "# Base URL\nNEXT_PUBLIC_API_URL=http://localhost:8080\n\n";

  test("an added key brings the render's comment with it", async () => {
    const next = `${local}# Public URL of the web app\nWEB_APP_URL=http://localhost:3000\n\n`;
    const outcome = await plan(PATH, local, next);
    expect(outcome.status).toBe("patch");
    expect(outcome.write).toBe(next);
  });

  test("an updated value is replaced in place", async () => {
    const next = "# Base URL\nNEXT_PUBLIC_API_URL=http://localhost:3901\n\n";
    const outcome = await plan(PATH, local, next, {
      source: "recorded-answers",
      text: local,
    });
    expect(outcome.write).toBe(next);
  });

  test("a duplicated key updates the line that takes effect, the last one", async () => {
    const outcome = await plan(PATH, "A=1\nA=2\n", "A=3\n", {
      source: "recorded-answers",
      text: "A=2\n",
    });
    expect(outcome.write).toBe("A=1\nA=3\n");
  });

  test("an `export KEY=value` line is the key KEY and keeps its prefix", async () => {
    const outcome = await plan(PATH, "export A=1\n", "A=3\nB=2\n", {
      source: "recorded-answers",
      text: "A=1\n",
    });
    expect(outcome.changes.map((c) => [c.path[0], c.op])).toEqual([
      ["A", "update"],
      ["B", "add"],
    ]);
    expect(outcome.write).toBe("export A=3\nB=2\n");
  });

  test("a commented-out key counts as absent", async () => {
    const commented = "# NEXT_PUBLIC_API_URL=http://localhost:8080\n";
    const outcome = await plan(PATH, commented, local);
    expect(outcome.changes[0]?.op).toBe("add");
  });
});

describe("compose.yaml", () => {
  const PATH = "compose.yaml";
  const local = [
    "# local notes survive",
    "services:",
    "  backend:",
    "    build: .",
    "    environment:",
    "      PORT: 8080",
    "",
  ].join("\n");

  test("an added service key is merged into the document with its comments", async () => {
    const next = [
      "services:",
      "  backend:",
      "    build: .",
      "    environment:",
      "      PORT: 8080",
      "      WEB_APP_URL: http://localhost:3000",
      "",
    ].join("\n");
    const outcome = await plan(PATH, local, next);
    expect(outcome.status).toBe("patch");
    expect(outcome.write).toBe(
      [
        "# local notes survive",
        "services:",
        "  backend:",
        "    build: .",
        "    environment:",
        "      PORT: 8080",
        "      WEB_APP_URL: http://localhost:3000",
        "",
      ].join("\n"),
    );
  });

  test("a whole new service is added in block style", async () => {
    const next = `${local}  redis:\n    image: redis:7\n    ports:\n      - 127.0.0.1:6379:6379\n`;
    const outcome = await plan(PATH, local, next);
    expect(outcome.write).toContain(
      "  redis:\n    image: redis:7\n    ports:\n      - 127.0.0.1:6379:6379\n",
    );
  });
});

describe("text files", () => {
  const PATH = "apps/client/next.config.ts";
  const before = "const config = {};\nexport default config;\n";
  const next = "const config = { rewrites() {} };\nexport default config;\n";

  test("with no base a difference is a conflict with the exact diff", async () => {
    const outcome = await plan(PATH, before, next);
    expect(outcome.status).toBe("conflict");
    expect(outcome.write).toBeUndefined();
    expect(outcome.diff).toContain("+const config = { rewrites() {} };");
  });

  test("a local copy equal to the recorded-answers render fast-forwards", async () => {
    const outcome = await plan(PATH, before, next, {
      source: "recorded-answers",
      text: before,
    });
    expect(outcome.status).toBe("patch");
    expect(outcome.write).toBe(next);
    expect(outcome.diff).toContain("-const config = {};");
  });

  test("an edited copy is a conflict against the recorded-answers render", async () => {
    const edited = `// mine\n${before}`;
    const outcome = await plan(PATH, edited, next, {
      source: "recorded-answers",
      text: before,
    });
    expect(outcome.status).toBe("conflict");
  });

  test("an edited copy merges cleanly against a stored ancestor", async () => {
    const tail = "\n// a\n// b\n// c\n// d\nexport const extra = 1;\n";
    const outcome = await plan(
      PATH,
      `${before}${tail}`.replace("extra = 1", "extra = 2"),
      `${next}${tail}`,
      {
        source: "stored",
        text: `${before}${tail}`,
      },
    );
    expect(outcome.status).toBe("patch");
    expect(outcome.write).toBe(
      `${next}${tail}`.replace("extra = 1", "extra = 2"),
    );
  });

  test("an unparseable JSON file falls back to text", async () => {
    const outcome = await plan("tsconfig.json", "{ // c\n}", "{}\n");
    expect(outcome.status).toBe("conflict");
    expect(outcome.diff).toBeDefined();
  });
});

describe("keys the template removed", () => {
  const PATH = "apps/client/package.json";
  const withManager = json({ name: "client", packageManager: "bun@1.2.0" });
  const without = json({ name: "client" });
  const stored = (text: string): PatchBase => ({ source: "stored", text });
  const keys = (entries: [string, "keep" | "take"][]): FileResolutions => ({
    keys: new Map(entries),
  });

  test("an unedited key the render dropped is removed", async () => {
    const outcome = await plan(PATH, withManager, without, stored(withManager));
    expect(outcome.status).toBe("patch");
    expect(outcome.changes).toEqual([
      {
        path: ["packageManager"],
        op: "remove",
        removal: true,
        local: "bun@1.2.0",
      },
    ]);
    expect(outcome.write).toBe(without);
  });

  test("a reconstructed base is an ancestor too", async () => {
    const outcome = await plan(PATH, withManager, without, {
      source: "reconstructed",
      text: withManager,
    });
    expect(outcome.write).toBe(without);
  });

  test("a recorded-answers base never removes", async () => {
    const outcome = await plan(PATH, withManager, without, {
      source: "recorded-answers",
      text: withManager,
    });
    expect(outcome.status).toBe("unchanged");
    expect(outcome.write).toBeUndefined();
  });

  test("with no base nothing is removed", async () => {
    const outcome = await plan(PATH, withManager, without);
    expect(outcome.status).toBe("unchanged");
  });

  test("a key anbase never wrote stays", async () => {
    const local = json({ name: "client", private: true });
    const outcome = await plan(PATH, local, without, stored(without));
    expect(outcome.status).toBe("unchanged");
  });

  test("an edited key the render dropped is a conflict that blocks", async () => {
    const edited = json({ name: "client", packageManager: "bun@1.3.0" });
    const outcome = await plan(PATH, edited, without, stored(withManager));
    expect(outcome.status).toBe("conflict");
    expect(outcome.blocked).toBe(true);
    expect(outcome.changes).toEqual([
      {
        path: ["packageManager"],
        op: "conflict",
        removal: true,
        local: "bun@1.3.0",
        resolution: undefined,
      },
    ]);
    expect(outcome.write).toBeUndefined();
  });

  test("--take on the conflict removes the key", async () => {
    const edited = json({ name: "client", packageManager: "bun@1.3.0" });
    const outcome = await plan(
      PATH,
      edited,
      without,
      stored(withManager),
      same,
      keys([["packageManager", "take"]]),
    );
    expect(outcome.blocked).toBe(false);
    expect(outcome.write).toBe(without);
  });

  test("--keep on the conflict keeps the key and unblocks", async () => {
    const edited = json({ name: "client", packageManager: "bun@1.3.0" });
    const outcome = await plan(
      PATH,
      edited,
      without,
      stored(withManager),
      same,
      {
        keys: new Map(),
        file: "keep",
      },
    );
    expect(outcome.blocked).toBe(false);
    expect(outcome.write).toBeUndefined();
    expect(outcome.base).toBeUndefined();
  });

  test("--keep on a plain removal declines it", async () => {
    const outcome = await plan(
      PATH,
      withManager,
      without,
      stored(withManager),
      same,
      keys([["packageManager", "keep"]]),
    );
    expect(outcome.status).toBe("unchanged");
    expect(outcome.changes[0]?.resolution).toBe("keep");
  });

  test("an env key the render dropped goes with its comment", async () => {
    const before = "# API\nAPI_URL=a\n\n# Legacy\nLEGACY=1\n\n";
    const after = "# API\nAPI_URL=a\n\n";
    const outcome = await plan(".env.example", before, after, stored(before));
    expect(outcome.write).toBe(after);
  });

  test("a YAML key the render dropped is removed", async () => {
    const before = "services:\n  api:\n    image: a\n    old: 1\n";
    const after = "services:\n  api:\n    image: a\n";
    const outcome = await plan("compose.yaml", before, after, stored(before));
    expect(outcome.write).toBe(after);
  });
});

describe("wrangler.jsonc", () => {
  const PATH = "apps/backend/wrangler.jsonc";
  const base = [
    "{",
    "  // the Worker",
    '  "name": "app-backend",',
    '  "env": {',
    '    "staging": {',
    "      // bindings anbase manages",
    '      "vars": { "LOG_LEVEL": "debug" },',
    '      "legacy": true,',
    "    },",
    "  },",
    "}",
    "",
  ].join("\n");

  test("edits on both sides of one env block merge key by key, comments kept", async () => {
    const local = base.replace(
      '"vars": { "LOG_LEVEL": "debug" },',
      '"vars": { "LOG_LEVEL": "debug", "MINE": "1" }, // mine',
    );
    const next = base
      .replace('"LOG_LEVEL": "debug"', '"LOG_LEVEL": "info"')
      .replace('      "legacy": true,\n', "");
    const outcome = await plan(PATH, local, next, {
      source: "stored",
      text: base,
    });
    expect(outcome.status).toBe("patch");
    expect(outcome.changes.map((c) => [formatKeyPath(c.path), c.op])).toEqual([
      ["env.staging.vars.LOG_LEVEL", "update"],
      ["env.staging.legacy", "remove"],
    ]);
    expect(outcome.write).toBe(
      local
        .replace('"LOG_LEVEL": "debug"', '"LOG_LEVEL": "info"')
        .replace('      "legacy": true,\n', ""),
    );
    expect(outcome.write).toContain("// the Worker");
    expect(outcome.write).toContain("// bindings anbase manages");
    expect(outcome.write).toContain("// mine");
  });

  test("the same value edited on both sides is a conflict", async () => {
    const local = base.replace('"LOG_LEVEL": "debug"', '"LOG_LEVEL": "warn"');
    const next = base.replace('"LOG_LEVEL": "debug"', '"LOG_LEVEL": "info"');
    const outcome = await plan(PATH, local, next, {
      source: "stored",
      text: base,
    });
    expect(outcome.status).toBe("conflict");
    expect(outcome.changes).toEqual([
      {
        path: ["env", "staging", "vars", "LOG_LEVEL"],
        op: "conflict",
        next: "info",
        local: "warn",
        resolution: undefined,
      },
    ]);
  });

  test("a file that is not JSONC falls back to text", async () => {
    const outcome = await plan(PATH, "{ nope", base);
    expect(outcome.status).toBe("conflict");
    expect(outcome.diff).toBeDefined();
  });
});

describe("an edit the key editor cannot make exactly", () => {
  const stored = (text: string): PatchBase => ({ source: "stored", text });

  test("removing a YAML anchor still aliased falls back to text", async () => {
    const local = "base: &b\n  k: 1\nuse: *b\n";
    const next = "use:\n  k: 1\n";
    const outcome = await plan("compose.yaml", local, next, stored(local));
    expect(outcome.changes).toEqual([]);
    expect(outcome.diff).toBeDefined();
    expect(outcome.status).toBe("patch");
    expect(outcome.write).toBe(next);
    expect(yaml.parse(outcome.write ?? "")).toEqual({ use: { k: 1 } });
  });

  test("a text merge that no longer parses is a blocked conflict, never written", async () => {
    const base =
      "defaults: &d\n  image: node\nsvc:\n  <<: *d\n  port: 1\nextra: 1\n";
    const next = "svc:\n  image: node\n  port: 1\nextra: 1\n";
    const local = `${base}mine:\n  <<: *d\n  port: 2\n`;
    const outcome = await plan("compose.yaml", local, next, stored(base));
    expect(outcome.status).toBe("conflict");
    expect(outcome.blocked).toBe(true);
    expect(outcome.write).toBeUndefined();
  });

  test("--take on such a conflict writes the render", async () => {
    const base =
      "defaults: &d\n  image: node\nsvc:\n  <<: *d\n  port: 1\nextra: 1\n";
    const next = "svc:\n  image: node\n  port: 1\nextra: 1\n";
    const local = `${base}mine:\n  <<: *d\n  port: 2\n`;
    const outcome = await plan(
      "compose.yaml",
      local,
      next,
      stored(base),
      same,
      {
        keys: new Map(),
        file: "take",
      },
    );
    expect(outcome.blocked).toBe(false);
    expect(outcome.write).toBe(next);
  });

  test("a key removed through a YAML alias never drops the aliased neighbour", async () => {
    const base = "a:\n  b: 1\n  d: 2\nc:\n  b: 1\n  d: 2\n";
    const next = "a:\n  d: 2\nc:\n  b: 1\n  d: 2\n";
    const local = "a: &x\n  b: 1\n  d: 2\nc: *x\n";
    const outcome = await plan("compose.yaml", local, next, stored(base));
    if (outcome.write !== undefined) {
      expect(yaml.parse(outcome.write)).toEqual({
        a: { d: 2 },
        c: { b: 1, d: 2 },
      });
    }
    expect(outcome.status).toBe("conflict");
  });

  test("a render with a __proto__ key is compared as text, never merged", async () => {
    const outcome = await plan(
      "a.json",
      '{"a":1}\n',
      '{"a":1,"__proto__":{"polluted":"yes"}}\n',
    );
    expect(outcome.changes).toEqual([]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test("a cyclic YAML document is compared as text", async () => {
    const local = "a: &x\n  b: *x\nz: 1\n";
    const outcome = await plan("c.yaml", local, "z: 2\n", stored(local));
    expect(outcome.changes).toEqual([]);
  });

  test("a JSONC file with a duplicated key falls back to text", async () => {
    const local = '{\n  "a": 1,\n  "a": 2\n}\n';
    const outcome = await plan("w.jsonc", local, '{\n  "b": 1\n}\n');
    expect(outcome.changes).toEqual([]);
    expect(outcome.status).toBe("conflict");
  });

  test("a removed key takes only the comment lines the base had above it", async () => {
    const base = "# Legacy token\nLEGACY=1\n\nAPI=a\n";
    const local = "# ours: keep until Q3\n# Legacy token\nLEGACY=1\n\nAPI=a\n";
    const outcome = await plan(".env.example", local, "API=a\n", stored(base));
    expect(outcome.write).toBe("# ours: keep until Q3\n\nAPI=a\n");
  });
});

describe("openapi.yaml", () => {
  test("a changed integer key's value updates it in place", async () => {
    const base = "responses:\n  200: old\n  404: nf\n";
    const next = "responses:\n  200: new\n  404: nf\n";
    const outcome = await plan("openapi.yaml", base, next, {
      source: "stored",
      text: base,
    });
    expect(outcome.status).toBe("patch");
    expect(outcome.write).toBe(next);
  });

  test("a dropped boolean key is removed", async () => {
    const base = "flags:\n  true: 1\n  b: 2\n";
    const next = "flags:\n  b: 2\n";
    const outcome = await plan("openapi.yaml", base, next, {
      source: "stored",
      text: base,
    });
    expect(outcome.write).toBe(next);
  });
});
