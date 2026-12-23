import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {
  locateShadcnRegistry,
  readShadcnCatalog,
  readShadcnItem,
  SHADCN_CLI_VERSION,
  SHADCN_ITEM_CATEGORIES,
  SHADCN_REGISTRY_INVALID_CODE,
  SHADCN_REGISTRY_SOURCE,
} from "../src/shadcn-registry";
import { addCommand } from "../src/tools/registry-items";
import { modernClient } from "./support/modern-client";

const SCOPE = "@anbase";
const VERSION = "9.9.9";
const PINNED = `shadcn@${SHADCN_CLI_VERSION}`;
const REGISTRY_PATH = "node_modules/@anbase/cli/registry";
const CHECKOUT_REGISTRY = join(
  import.meta.dir,
  "../../../packages/cli/registry/registry.json",
);
const CLI_SKILL = join(
  import.meta.dir,
  "../../../plugins/anbase-kit/skills/anbase-cli/SKILL.md",
);

const CATALOG = {
  name: "anbase",
  homepage: "https://example.com",
  items: [
    {
      name: "drawer",
      type: "registry:ui",
      title: "Drawer (Base UI)",
      description: "Bottom sheet.",
      categories: ["copy-source"],
      meta: { anbaseRequires: [] },
    },
    {
      name: "combobox",
      type: "registry:ui",
      title: "Combobox",
      description: "Searchable select.",
      categories: ["copy-source"],
      meta: { anbaseRequires: ["command"] },
    },
    {
      name: "button",
      type: "registry:item",
      title: "button (@anbase/components)",
      description: "Button from @anbase/components.",
      categories: ["package"],
    },
  ],
};
const DRAWER = { name: "drawer", type: "registry:ui", files: [] };
const COMBOBOX = {
  name: "combobox",
  type: "registry:ui",
  meta: { anbaseRequires: ["command"] },
};

let project: string;
let empty: string;
let broken: string;
let client: Client;

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value));
}

/** A project with an installed `@anbase/cli` whose registry holds `files`. */
function projectWith(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "anbase-registry-project-"));
  const cli = join(dir, "node_modules", SCOPE, "cli");
  mkdirSync(join(cli, "registry"), { recursive: true });
  writeJson(join(cli, "package.json"), {
    name: `${SCOPE}/cli`,
    version: VERSION,
  });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(cli, "registry", name), text);
  }
  return dir;
}

/** The tool's JSON text result, as the other docs-mcp tools return theirs. */
function payloadOf(result: Record<string, unknown>): Record<string, unknown> {
  const content: unknown[] = Array.isArray(result.content)
    ? result.content
    : [];
  const [first] = content;
  const hasText =
    typeof first === "object" && first !== null && "text" in first;
  const text = hasText && typeof first.text === "string" ? first.text : "";
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`not a JSON object: ${JSON.stringify(result)}`);
  }
  return Object.fromEntries(Object.entries(parsed));
}

function listCall(args: Record<string, unknown>) {
  return client
    .callTool({ name: "list_registry_items", arguments: args })
    .then(payloadOf);
}

beforeAll(async () => {
  project = projectWith({
    "registry.json": JSON.stringify(CATALOG),
    "drawer.json": JSON.stringify(DRAWER),
    "combobox.json": JSON.stringify(COMBOBOX),
  });
  broken = projectWith({ "registry.json": "{ not json", "x.json": "[]" });
  empty = mkdtempSync(join(tmpdir(), "anbase-registry-empty-"));
  const transport = new StdioClientTransport({
    command: "bun",
    args: [`${import.meta.dir}/../src/server.ts`],
    env: { ...process.env, ANBASE_DOCS_PROJECT_DIR: project },
  });
  client = modernClient("registry-tools-test");
  await client.connect(transport);
});

afterAll(async () => {
  await client.close();
  for (const dir of [project, empty, broken]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("locateShadcnRegistry", () => {
  test("finds the project's installed @anbase/cli registry", async () => {
    const location = await locateShadcnRegistry(project, SCOPE);
    expect(location?.source).toBe(SHADCN_REGISTRY_SOURCE.installed);
    expect(location?.version).toBe(VERSION);
  });

  test("falls back to this checkout's registry", async () => {
    const location = await locateShadcnRegistry(empty, SCOPE);
    expect(location?.source).toBe(SHADCN_REGISTRY_SOURCE.checkout);
  });
});

describe("reading a broken registry", () => {
  test("a corrupt catalog throws the coded error, never an empty list", async () => {
    const location = await locateShadcnRegistry(broken, SCOPE);
    if (!location) throw new Error("no registry");
    await expect(readShadcnCatalog(location)).rejects.toMatchObject({
      code: SHADCN_REGISTRY_INVALID_CODE,
    });
  });

  test("an item that is not an item object throws the coded error", async () => {
    const location = await locateShadcnRegistry(broken, SCOPE);
    if (!location) throw new Error("no registry");
    await expect(readShadcnItem(location, "x")).rejects.toMatchObject({
      code: SHADCN_REGISTRY_INVALID_CODE,
    });
  });

  test("the list tool reports it as an error", async () => {
    const result = await client.callTool({
      name: "list_registry_items",
      arguments: { projectDir: broken },
    });
    expect(result.isError).toBe(true);
  });
});

describe("addCommand", () => {
  test("pins shadcn, puts prerequisites first and quotes paths that need it", () => {
    const location = {
      dir: "/work/my app/node_modules/@anbase/cli/registry",
      version: VERSION,
      source: SHADCN_REGISTRY_SOURCE.installed,
    };
    const add = addCommand(location, "/work/my app", ["command", "combobox"]);
    expect(add.command).toBe("bunx");
    expect(add.args).toEqual([
      PINNED,
      "add",
      `${REGISTRY_PATH}/command.json`,
      `${REGISTRY_PATH}/combobox.json`,
    ]);
    const quoted = addCommand(location, "/elsewhere", ["drawer"]);
    expect(quoted.display).toBe(
      `bunx ${PINNED} add '../work/my app/${REGISTRY_PATH}/drawer.json'`,
    );
  });
});

describe("registry tools", () => {
  test("list_registry_items lists the catalog, each with its add command", async () => {
    const payload = await listCall({});
    expect(payload.source).toBe(SHADCN_REGISTRY_SOURCE.installed);
    expect(payload.version).toBe(VERSION);
    expect(payload.total).toBe(3);
    expect(payload.nextCursor).toBeNull();
    const combobox = JSON.stringify(payload.items);
    expect(combobox).toContain(
      `"display":"bunx ${PINNED} add ${REGISTRY_PATH}/command.json ${REGISTRY_PATH}/combobox.json"`,
    );
    expect(combobox).toContain('"requires":["command"]');
  });

  test("list_registry_items filters by category and query", async () => {
    const byCategory = await listCall({ category: "package" });
    expect(JSON.stringify(byCategory.items)).toContain('"button"');
    expect(JSON.stringify(byCategory.items)).not.toContain('"drawer"');
    const byQuery = await listCall({ query: "SHEET" });
    expect(JSON.stringify(byQuery.items)).toContain('"drawer"');
    expect(JSON.stringify(byQuery.items)).not.toContain('"button"');
  });

  test("list_registry_items pages with limit and cursor", async () => {
    const first = await listCall({ limit: 2 });
    expect(first.nextCursor).toBe("2");
    expect(JSON.stringify(first.items)).not.toContain('"button"');
    const second = await listCall({ limit: 2, cursor: "2" });
    expect(second.nextCursor).toBeNull();
    expect(JSON.stringify(second.items)).toContain('"button"');
  });

  test("get_registry_item returns the item with prerequisites in its command", async () => {
    const payload = payloadOf(
      await client.callTool({
        name: "get_registry_item",
        arguments: { name: "combobox" },
      }),
    );
    expect(payload.found).toBe(true);
    expect(payload.item).toEqual(COMBOBOX);
    expect(JSON.stringify(payload.add)).toContain(
      `"args":["${PINNED}","add","${REGISTRY_PATH}/command.json","${REGISTRY_PATH}/combobox.json"]`,
    );
  });

  test("get_registry_item reports an unknown item", async () => {
    const payload = payloadOf(
      await client.callTool({
        name: "get_registry_item",
        arguments: { name: "nothing-here" },
      }),
    );
    expect(payload).toEqual({ found: false, name: "nothing-here" });
  });

  test("get_registry_item refuses a path and the catalog's own name", async () => {
    for (const name of ["../package", "registry"]) {
      const result = await client.callTool({
        name: "get_registry_item",
        arguments: { name },
      });
      expect(result.isError).toBe(true);
    }
  });
});

describe("the closed sets match what the CLI writes", () => {
  test("every category in the generated catalog is a known category, and back", () => {
    const catalog: unknown = JSON.parse(
      readFileSync(CHECKOUT_REGISTRY, "utf8"),
    );
    const used = new Set(
      JSON.stringify(catalog).match(/"categories":\["[a-z-]+"\]/g),
    );
    const categories = [...used].map((entry) => entry.split('"')[3]).sort();
    expect(categories).toEqual([...SHADCN_ITEM_CATEGORIES].sort());
  });

  test("the docs' shadcn examples pin the same version the add commands do", () => {
    const skill = readFileSync(CLI_SKILL, "utf8");
    const pinned = new Set(skill.match(/shadcn@\d+\.\d+\.\d+/g));
    expect([...pinned]).toEqual([PINNED]);
  });
});
