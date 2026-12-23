import { describe, expect, test } from "bun:test";
import {
  applyKeyEdits,
  keyEditorFor,
  selectKeyEditor,
  setEdit,
  setKey,
} from "../src";

const jsonc = selectKeyEditor("jsonc");
const json = selectKeyEditor("json");
const env = selectKeyEditor("env");
const yaml = selectKeyEditor("yaml");

const WRANGLER = `{
  // the Worker
  "name": "app",
  "main": "src/worker.ts",
  "env": {
    "dev": { "vars": {} },
  },
}
`;

describe("setKey position: jsonc", () => {
  test("after a sibling, comments kept", () => {
    const out = setKey(jsonc, WRANGLER, ["compatibility_date"], "2026-09-01", {
      position: { after: "name" },
    });
    expect(out).toBe(`{
  // the Worker
  "name": "app",
  "compatibility_date": "2026-09-01",
  "main": "src/worker.ts",
  "env": {
    "dev": { "vars": {} },
  },
}
`);
  });

  test("before the first key, which keeps the comment above it", () => {
    const out = setKey(jsonc, WRANGLER, ["$schema"], "x.json", {
      position: { before: "name" },
    });
    expect(out).toBe(`{
  "$schema": "x.json",
  // the Worker
  "name": "app",
  "main": "src/worker.ts",
  "env": {
    "dev": { "vars": {} },
  },
}
`);
  });

  test("a sibling the object lacks, or no position, appends", () => {
    const missing = setKey(jsonc, WRANGLER, ["routes"], [], {
      position: { after: "nope" },
    });
    const plain = setKey(jsonc, WRANGLER, ["routes"], []);
    expect(missing).toBe(plain);
    expect(plain).toContain(
      '"env": {\n    "dev": { "vars": {} },\n  },\n  "routes": []',
    );
  });

  test("an existing key keeps its place", () => {
    const out = setKey(jsonc, WRANGLER, ["main"], "src/other.ts", {
      position: { before: "name" },
    });
    expect(out).toBe(WRANGLER.replace("src/worker.ts", "src/other.ts"));
  });
});

describe("setKey position: json", () => {
  const text = `{\n  "a": 1,\n  "c": 3\n}\n`;

  test("after and before a sibling", () => {
    expect(setKey(json, text, ["b"], 2, { position: { after: "a" } })).toBe(
      `{\n  "a": 1,\n  "b": 2,\n  "c": 3\n}\n`,
    );
    expect(setKey(json, text, ["b"], 2, { position: { before: "a" } })).toBe(
      `{\n  "b": 2,\n  "a": 1,\n  "c": 3\n}\n`,
    );
  });

  test("nested: a new key inside an existing object", () => {
    const nested = `{\n  "o": {\n    "x": 1,\n    "z": 3\n  }\n}\n`;
    const out = applyKeyEdits(json, nested, [
      setEdit(["o", "y"], 2, { after: "x" }),
    ]);
    expect(Object.keys(JSON.parse(out).o)).toEqual(["x", "y", "z"]);
  });

  test("package.json's own key order wins over a position", () => {
    const pkg = keyEditorFor("package.json");
    if (!pkg) throw new Error("no editor");
    const text = `${JSON.stringify({ name: "p", scripts: { dev: "x" } }, null, 2)}\n`;
    const out = setKey(pkg, text, ["version"], "1.0.0", {
      position: { after: "scripts" },
    });
    expect(Object.keys(JSON.parse(out))).toEqual([
      "name",
      "version",
      "scripts",
    ]);
  });
});

describe("setKey position: yaml", () => {
  const text = "services:\n  api:\n    image: a # the image\n    ports: []\n";

  test("after a sibling, comments kept", () => {
    const out = setKey(yaml, text, ["services", "api", "restart"], "always", {
      position: { after: "image" },
    });
    expect(out).toBe(
      "services:\n  api:\n    image: a # the image\n    restart: always\n    ports: []\n",
    );
  });

  test("before a sibling", () => {
    const out = setKey(yaml, text, ["services", "api", "restart"], "always", {
      position: { before: "image" },
    });
    expect(out).toBe(
      "services:\n  api:\n    restart: always\n    image: a # the image\n    ports: []\n",
    );
  });

  test("a missing parent is created at the end", () => {
    const out = setKey(
      yaml,
      text,
      ["volumes", "data"],
      {},
      {
        position: { after: "services" },
      },
    );
    expect(out.endsWith("volumes:\n  data: {}\n")).toBe(true);
  });
});

describe("setKey position: env", () => {
  const text = "# The API\nAPI_URL=x\n\n# Database\nDATABASE_URL=y\n";

  test("after a sibling's line", () => {
    expect(
      setKey(env, text, ["API_KEY"], "k", { position: { after: "API_URL" } }),
    ).toBe("# The API\nAPI_URL=x\nAPI_KEY=k\n\n# Database\nDATABASE_URL=y\n");
  });

  test("before a sibling and its comment", () => {
    const template = "# Redis\nREDIS_URL=r\n";
    const out = setKey(env, text, ["REDIS_URL"], "r", {
      position: { before: "DATABASE_URL" },
      template,
    });
    expect(out).toBe(
      "# The API\nAPI_URL=x\n\n# Redis\nREDIS_URL=r\n# Database\nDATABASE_URL=y\n",
    );
  });

  test("a template's blank lines around the key come with it where the file lacks them", () => {
    const template = "# Redis\nREDIS_URL=r\n\n# Database\nDATABASE_URL=y\n";
    const packed = "# The API\nAPI_URL=x\n# Database\nDATABASE_URL=y\n";
    expect(
      setKey(env, packed, ["REDIS_URL"], "r", {
        position: { before: "DATABASE_URL" },
        template,
      }),
    ).toBe(
      "# The API\nAPI_URL=x\n# Redis\nREDIS_URL=r\n\n# Database\nDATABASE_URL=y\n",
    );
  });

  test("a sibling the file lacks appends, as without a position", () => {
    expect(setKey(env, text, ["X"], "1", { position: { after: "NOPE" } })).toBe(
      setKey(env, text, ["X"], "1"),
    );
  });
});
