import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { packageExportGroups } from "../scripts/package-exports";
import { REGISTRY, REGISTRY_ITEM_IDS } from "../src/registry";
import {
  REGISTRY_DEPENDENCY_SPECS,
  spec,
} from "../src/registry/dependency-specs";
import {
  buildShadcnRegistry,
  copySourceItem,
  PACKAGE_EXPORT_GROUPS,
  type PackageExportGroup,
  packageItem,
  resolveShadcnOptions,
  SHADCN_CATALOG_NAME,
  SHADCN_ITEM_CATEGORY,
  SHADCN_ITEM_TYPE,
  SHADCN_REGISTRY_DEFAULTS,
  shadcnFile,
  shadcnOptionProblems,
  shadcnRegistryFiles,
  sourceItems,
  TARGET_DIRECTORIES,
} from "../src/registry/shadcn";
import {
  type RegistrySourceItem,
  selectRegistrySource,
} from "../src/registry/source";

const REGISTRY_DIR = join(import.meta.dir, "..", "registry");
const PACKAGE_ENTRY = join(import.meta.dir, "../../components/src/index.ts");
const HOSTED = "https://registry.example/r/{name}.json";
const JSON_SUFFIX = ".json";

const BUTTON_GROUP: PackageExportGroup = {
  module: "./button",
  values: ["Button", "buttonVariants"],
  types: ["ButtonProps"],
};

function sourceItem(
  overrides: Partial<RegistrySourceItem>,
): RegistrySourceItem {
  return {
    id: "widget",
    name: "Widget",
    description: "A widget.",
    dependencies: [],
    files: [{ target: "src/components/ui/widget.tsx", content: "x" }],
    ...overrides,
  };
}

describe("shadcnFile", () => {
  test("a ui target resolves through the project's ui alias", () => {
    expect(
      shadcnFile(
        { target: "src/components/ui/sonner.tsx", content: "x" },
        TARGET_DIRECTORIES,
      ),
    ).toEqual({
      path: "src/components/ui/sonner.tsx",
      type: SHADCN_ITEM_TYPE.ui,
      target: "@ui/sonner.tsx",
      content: "x",
    });
  });

  test("any other component directory resolves through the components alias", () => {
    const file = shadcnFile(
      { target: "src/components/auth/sign-in-form.tsx", content: "x" },
      TARGET_DIRECTORIES,
    );
    expect(file.target).toBe("@components/auth/sign-in-form.tsx");
    expect(file.type).toBe(SHADCN_ITEM_TYPE.component);
  });

  test("a target outside the known directories is refused, not guessed", () => {
    expect(() =>
      shadcnFile({ target: "src/lib/x.ts", content: "x" }, TARGET_DIRECTORIES),
    ).toThrow(/No shadcn target for "src\/lib\/x.ts"/);
  });

  test("the directories are an option", () => {
    const file = shadcnFile({ target: "lib/x.ts", content: "x" }, [
      {
        prefix: "lib/",
        placeholder: "@lib/",
        importAlias: "@/lib/",
        type: SHADCN_ITEM_TYPE.item,
      },
    ]);
    expect(file.target).toBe("@lib/x.ts");
  });

  test("a relative import into another directory becomes the alias shadcn rewrites", () => {
    const file = shadcnFile(
      {
        target: "src/components/auth/otp.tsx",
        content: 'import { InputOTP } from "../ui/input-otp";\n',
      },
      TARGET_DIRECTORIES,
    );
    expect(file.content).toBe(
      'import { InputOTP } from "@/components/ui/input-otp";\n',
    );
  });

  test("a dynamic import into another directory is aliased too", () => {
    const file = shadcnFile(
      {
        target: "src/components/auth/otp.tsx",
        content: 'const otp = await import("../ui/input-otp");\n',
      },
      TARGET_DIRECTORIES,
    );
    expect(file.content).toBe(
      'const otp = await import("@/components/ui/input-otp");\n',
    );
  });

  test("comments and strings are left alone, even when they look like imports", () => {
    const content = [
      '// import { x } from "../../lib/x";',
      '/* export { y } from "../../lib/y"; */',
      "const hint = \"import from '../../lib/z'\";",
      "const tip = `from '../../lib/w'`;",
      "",
    ].join("\n");
    const file = shadcnFile(
      { target: "src/components/auth/otp.tsx", content },
      TARGET_DIRECTORIES,
    );
    expect(file.content).toBe(content);
  });

  test("a relative import inside one directory stays relative", () => {
    const content = 'import { Command } from "./command";\n';
    const file = shadcnFile(
      { target: "src/components/ui/combobox.tsx", content },
      TARGET_DIRECTORIES,
    );
    expect(file.content).toBe(content);
  });

  test("a relative import outside every directory is refused", () => {
    expect(() =>
      shadcnFile(
        {
          target: "src/components/ui/x.tsx",
          content: 'import { y } from "../../lib/y";\n',
        },
        TARGET_DIRECTORIES,
      ),
    ).toThrow(/imports "..\/..\/lib\/y", outside every target directory/);
  });
});

describe("copySourceItem", () => {
  test("carries every item's dependencies exactly as the trust records pin them", () => {
    for (const id of REGISTRY_ITEM_IDS) {
      const item = copySourceItem(REGISTRY[id], SHADCN_REGISTRY_DEFAULTS);
      expect(item.dependencies).toEqual(REGISTRY[id].dependencies);
    }
    const sonner = copySourceItem(REGISTRY.sonner, SHADCN_REGISTRY_DEFAULTS);
    expect(sonner.dependencies).toContain(
      spec(REGISTRY_DEPENDENCY_SPECS.sonner),
    );
  });

  test("with no hosted url, no item names a namespace shadcn would look up", () => {
    const registry = buildShadcnRegistry({
      copySource: REGISTRY_ITEM_IDS.map((id) => REGISTRY[id]),
      packageExports: PACKAGE_EXPORT_GROUPS,
    });
    const namespaced = registry.items.flatMap(
      (item) => item.registryDependencies ?? [],
    );
    expect(namespaced).toEqual([]);
    const combobox = registry.items.find((item) => item.name === "combobox");
    expect(combobox?.meta).toMatchObject({ anbaseRequires: ["command"] });
    expect(combobox?.docs).toContain(
      "Add `command.json` in the same shadcn add call",
    );
  });

  test("a hosted url turns requires into namespaced registry dependencies", () => {
    const combobox = copySourceItem(REGISTRY.combobox, {
      ...SHADCN_REGISTRY_DEFAULTS,
      url: HOSTED,
    });
    expect(combobox.registryDependencies).toEqual(["@anbase/command"]);
  });

  test("the namespace option renames those dependencies", () => {
    const combobox = copySourceItem(REGISTRY.combobox, {
      ...SHADCN_REGISTRY_DEFAULTS,
      url: HOSTED,
      namespace: "@kit",
    });
    expect(combobox.registryDependencies).toEqual(["@kit/command"]);
  });

  test("names the modules to apply and the matching anbase command", () => {
    const item = copySourceItem(
      REGISTRY["sign-in-form"],
      SHADCN_REGISTRY_DEFAULTS,
    );
    expect(item.meta.anbaseModules).toEqual(["ui", "auth", "forms"]);
    expect(item.meta.anbaseCommand).toBe("anbase component add sign-in-form");
    expect(item.docs).toContain("`anbase add auth`");
    expect(item.categories).toEqual([SHADCN_ITEM_CATEGORY.copySource]);
  });

  test("the base module option replaces ui", () => {
    const item = copySourceItem(REGISTRY.sonner, {
      ...SHADCN_REGISTRY_DEFAULTS,
      baseModule: "theme",
    });
    expect(item.meta.anbaseModules).toEqual(["theme"]);
  });

  test("an item with no files is refused", () => {
    expect(() =>
      copySourceItem(sourceItem({ files: [] }), SHADCN_REGISTRY_DEFAULTS),
    ).toThrow(/has no files/);
  });

  test("every item writes what component add writes, at the same path", () => {
    for (const id of REGISTRY_ITEM_IDS) {
      const item = copySourceItem(REGISTRY[id], SHADCN_REGISTRY_DEFAULTS);
      const expected = REGISTRY[id].files.map((file) => ({
        path: file.target,
        content: file.content.replaceAll('"../ui/', '"@/components/ui/'),
      }));
      const written = (item.files ?? []).map(({ path, content }) => ({
        path,
        content,
      }));
      expect(written).toEqual(expected);
    }
  });
});

describe("packageItem", () => {
  test("copies nothing and installs nothing", () => {
    const item = packageItem(BUTTON_GROUP, SHADCN_REGISTRY_DEFAULTS);
    expect(item.name).toBe("button");
    expect(item.type).toBe(SHADCN_ITEM_TYPE.item);
    expect(item.files).toBeUndefined();
    expect(item.dependencies).toBeUndefined();
    expect(item.docs).toContain(
      'import { Button, buttonVariants } from "@anbase/components";',
    );
    expect(item.meta.exports).toEqual([
      "Button",
      "buttonVariants",
      "ButtonProps",
    ]);
  });

  test("a types-only group gets a type import", () => {
    const item = packageItem(
      { module: "./lib/shapes", values: [], types: ["Shape"] },
      SHADCN_REGISTRY_DEFAULTS,
    );
    expect(item.name).toBe("lib-shapes");
    expect(item.docs).toContain(
      'import type { Shape } from "@anbase/components";',
    );
  });

  test("only a leading ./ is dropped from the name", () => {
    const item = packageItem(
      { module: "./a/./b", values: ["X"], types: [] },
      SHADCN_REGISTRY_DEFAULTS,
    );
    expect(item.name).toBe("a-.-b");
  });

  test("defaults to the ui module as the one that installs the package", () => {
    const item = packageItem(BUTTON_GROUP, SHADCN_REGISTRY_DEFAULTS);
    expect(item.docs).toContain("`anbase add ui` installs");
    expect(item.meta.anbaseModules).toEqual(["ui"]);
  });

  test("the package options name the import source and its module", () => {
    const item = packageItem(BUTTON_GROUP, {
      ...SHADCN_REGISTRY_DEFAULTS,
      packageName: "@kit/ui",
      baseModule: "theme",
    });
    expect(item.docs).toContain('from "@kit/ui";');
    expect(item.docs).toContain("`anbase add theme` installs");
    expect(item.meta.package).toBe("@kit/ui");
    expect(item.meta.anbaseModules).toEqual(["theme"]);
  });
});

describe("shadcn registry options", () => {
  test("the defaults pass", () => {
    expect(shadcnOptionProblems(SHADCN_REGISTRY_DEFAULTS)).toEqual([]);
  });

  test("each bad value is named by its option", () => {
    const problems = shadcnOptionProblems({
      ...SHADCN_REGISTRY_DEFAULTS,
      namespace: "anbase",
      name: " ",
      homepage: "ftp://x",
      url: "https://x/r/item.json",
    });
    expect(problems.map(({ option }) => option)).toEqual([
      "namespace",
      "name",
      "homepage",
      "url",
    ]);
  });

  test("an undefined override keeps the default", () => {
    expect(resolveShadcnOptions({ namespace: undefined, name: "kit" })).toEqual(
      { ...SHADCN_REGISTRY_DEFAULTS, name: "kit" },
    );
  });
});

describe("buildShadcnRegistry", () => {
  test("lists every item in the catalog without file contents", () => {
    const registry = buildShadcnRegistry({
      copySource: [REGISTRY.sonner],
      packageExports: [BUTTON_GROUP],
    });
    expect(registry.catalog.name).toBe(SHADCN_REGISTRY_DEFAULTS.name);
    expect(registry.catalog.homepage).toBe(SHADCN_REGISTRY_DEFAULTS.homepage);
    expect(registry.catalog.items.map((item) => item.name)).toEqual([
      "sonner",
      "button",
    ]);
    const [sonner] = registry.catalog.items;
    expect(sonner?.$schema).toBeUndefined();
    expect(sonner?.files?.[0]?.content).toBeUndefined();
    expect(registry.items[0]?.files?.[0]?.content).toBe(
      REGISTRY.sonner.files[0]?.content,
    );
  });

  test("options override the catalog's name and homepage", () => {
    const registry = buildShadcnRegistry({
      copySource: [],
      packageExports: [],
      options: { name: "kit", homepage: "https://kit.example" },
    });
    expect(registry.catalog.name).toBe("kit");
    expect(registry.catalog.homepage).toBe("https://kit.example");
  });

  test("refuses invalid options", () => {
    expect(() =>
      buildShadcnRegistry({
        copySource: [],
        packageExports: [],
        options: { url: "https://x/r/item.json" },
      }),
    ).toThrow(/url must contain \{name\}/);
  });

  test("refuses two items with one name", () => {
    expect(() =>
      buildShadcnRegistry({
        copySource: [sourceItem({ id: "button" })],
        packageExports: [BUTTON_GROUP],
      }),
    ).toThrow(/named "button"/);
  });

  test("refuses an item named like the catalog", () => {
    expect(() =>
      buildShadcnRegistry({
        copySource: [],
        packageExports: [
          { module: `./${SHADCN_CATALOG_NAME}`, values: ["X"], types: [] },
        ],
      }),
    ).toThrow(/named "registry"/);
  });

  test("writes the catalog and one file per item", () => {
    const files = shadcnRegistryFiles(
      buildShadcnRegistry({
        copySource: [REGISTRY.sonner],
        packageExports: [BUTTON_GROUP],
      }),
    );
    expect([...files.keys()]).toEqual([
      "registry.json",
      "sonner.json",
      "button.json",
    ]);
  });
});

describe("packageExportGroups", () => {
  test("groups names by module, splitting values from types", () => {
    const source = [
      'export { A, type B, c } from "./a";',
      'export type { D } from "./d";',
      "export const local = 1;",
    ].join("\n");
    expect(packageExportGroups(source, "index.ts")).toEqual([
      { module: "./a", values: ["A", "c"], types: ["B"] },
      { module: "./d", values: [], types: ["D"] },
    ]);
  });

  test("merges two statements from one module", () => {
    const source = [
      'export { A } from "./a";',
      'export type { AProps } from "./a";',
    ].join("\n");
    expect(packageExportGroups(source, "index.ts")).toEqual([
      { module: "./a", values: ["A"], types: ["AProps"] },
    ]);
  });

  test("refuses a wildcard re-export", () => {
    expect(() =>
      packageExportGroups('export * from "./a";', "index.ts"),
    ).toThrow(/has no names to list/);
  });
});

describe("the committed registry", () => {
  test("its package exports match the components package's root entry", () => {
    const entry = readFileSync(PACKAGE_ENTRY, "utf8");
    expect(packageExportGroups(entry, PACKAGE_ENTRY)).toEqual([
      ...PACKAGE_EXPORT_GROUPS,
    ]);
  });

  test("is what the generator builds from today's sources", async () => {
    const files = shadcnRegistryFiles(
      buildShadcnRegistry({
        copySource: await sourceItems(selectRegistrySource()),
        packageExports: PACKAGE_EXPORT_GROUPS,
      }),
    );
    const committed = readdirSync(REGISTRY_DIR).filter((name) =>
      name.endsWith(JSON_SUFFIX),
    );
    expect(committed.sort()).toEqual([...files.keys()].sort());
    for (const [name, text] of files) {
      expect(readFileSync(join(REGISTRY_DIR, name), "utf8")).toBe(text);
    }
  });
});
