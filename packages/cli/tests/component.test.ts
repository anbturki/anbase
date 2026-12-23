import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MANIFEST_VERSION } from "@anbase/scaffold";
import { componentAddCommand } from "../src/commands/component";
import { copiedFormatter } from "../src/formatter";
import type { RegistrySource } from "../src/registry/source";

let cwd: string;
let calls: string[][];

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "anbase-component-test-"));
  calls = [];
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

async function writeManifest(
  modules: Record<string, { version: string; appliedAt: string }>,
): Promise<void> {
  await mkdir(join(cwd, ".anbase"), { recursive: true });
  await writeFile(
    join(cwd, ".anbase/manifest.json"),
    JSON.stringify({
      version: MANIFEST_VERSION,
      scope: "@test",
      appName: "test",
      preset: "empty",
      createdAt: "2026-08-23T00:00:00.000Z",
      modules,
    }),
  );
}

function fakeSourceWithRequires(): RegistrySource {
  return {
    kind: "local",
    async index() {
      return [
        { id: "widget", name: "Widget", description: "a fake item" },
        { id: "gadget", name: "Gadget", description: "requires widget" },
      ];
    },
    async item(id) {
      if (id === "widget") {
        return {
          id: "widget",
          name: "Widget",
          description: "a fake item",
          dependencies: [],
          files: [
            {
              target: "src/components/ui/widget.tsx",
              content: "export {};\n",
            },
          ],
        };
      }
      if (id === "gadget") {
        return {
          id: "gadget",
          name: "Gadget",
          description: "requires widget",
          dependencies: [],
          requires: ["widget"],
          files: [
            {
              target: "src/components/ui/gadget.tsx",
              content: 'import "./widget";\n',
            },
          ],
        };
      }
      return undefined;
    },
  };
}

function fakeSourceWithModuleRequirement(): RegistrySource {
  return {
    kind: "local",
    async index() {
      return [{ id: "sprocket", name: "Sprocket", description: "needs auth" }];
    },
    async item(id) {
      if (id !== "sprocket") return undefined;
      return {
        id: "sprocket",
        name: "Sprocket",
        description: "needs auth",
        dependencies: [],
        requiresModules: ["auth"],
        files: [
          {
            target: "src/components/auth/sprocket.tsx",
            content: "export {};\n",
          },
        ],
      };
    },
  };
}

function fakeSource(): RegistrySource {
  return {
    kind: "local",
    async index() {
      return [{ id: "widget", name: "Widget", description: "a fake item" }];
    },
    async item(id) {
      if (id !== "widget") return undefined;
      return {
        id: "widget",
        name: "Widget",
        description: "a fake item",
        dependencies: [],
        files: [
          { target: "src/components/ui/widget.tsx", content: "export {};\n" },
        ],
      };
    },
  };
}

describe("componentAddCommand", () => {
  test("missing name is a usage error", async () => {
    const code = await componentAddCommand({
      names: [],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(code).toBe(2);
  });

  test("no .anbase/manifest.json is a clear error, not a crash", async () => {
    const code = await componentAddCommand({
      names: ["sonner"],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(code).toBe(1);
  });

  test("refuses when the ui module isn't applied", async () => {
    await writeManifest({
      base: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["sonner"],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(code).toBe(1);
  });

  test("unknown component name is a clear error", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["does-not-exist"],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(code).toBe(2);
  });

  test("writes the item's files and never touches the manifest", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(code).toBe(0);

    const written = await readFile(
      join(cwd, "apps/client/src/components/ui/widget.tsx"),
      "utf8",
    );
    expect(written).toBe("export {};\n");

    const manifestRaw = await readFile(
      join(cwd, ".anbase/manifest.json"),
      "utf8",
    );
    expect(JSON.parse(manifestRaw).modules.widget).toBeUndefined();
  });

  test("refuses to overwrite an existing file without --force", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const first = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(first).toBe(0);

    const second = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(second).toBe(1);
  });

  test("auto-adds a required item's files alongside the requested one", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["gadget"],
      force: false,
      cwd,
      source: fakeSourceWithRequires(),
    });
    expect(code).toBe(0);

    const gadget = await readFile(
      join(cwd, "apps/client/src/components/ui/gadget.tsx"),
      "utf8",
    );
    expect(gadget).toBe('import "./widget";\n');

    const widget = await readFile(
      join(cwd, "apps/client/src/components/ui/widget.tsx"),
      "utf8",
    );
    expect(widget).toBe("export {};\n");
  });

  test("does not re-add a required item whose files are already present", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const widgetOnly = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      source: fakeSourceWithRequires(),
    });
    expect(widgetOnly).toBe(0);

    await writeFile(
      join(cwd, "apps/client/src/components/ui/widget.tsx"),
      "// hand-edited\n",
    );

    const gadget = await componentAddCommand({
      names: ["gadget"],
      force: false,
      cwd,
      source: fakeSourceWithRequires(),
    });
    expect(gadget).toBe(0);

    const widget = await readFile(
      join(cwd, "apps/client/src/components/ui/widget.tsx"),
      "utf8",
    );
    expect(widget).toBe("// hand-edited\n");
  });

  test("refuses an item's declared requiresModules when that module isn't applied", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["sprocket"],
      force: false,
      cwd,
      source: fakeSourceWithModuleRequirement(),
    });
    expect(code).toBe(1);
  });

  test("succeeds once the item's declared requiresModules is applied", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
      auth: { version: "0.2.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["sprocket"],
      force: false,
      cwd,
      source: fakeSourceWithModuleRequirement(),
    });
    expect(code).toBe(0);
    const written = await readFile(
      join(cwd, "apps/client/src/components/auth/sprocket.tsx"),
      "utf8",
    );
    expect(written).toBe("export {};\n");
  });

  test("targetDir overrides the default apps/client write root", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      targetDir: "control-plane/web",
      source: fakeSource(),
    });
    expect(code).toBe(0);

    const written = await readFile(
      join(cwd, "control-plane/web/src/components/ui/widget.tsx"),
      "utf8",
    );
    expect(written).toBe("export {};\n");
  });

  test("noManifest refuses without it unless the flag is passed", async () => {
    const withoutFlag = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(withoutFlag).toBe(1);

    const withFlag = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      noManifest: true,
      source: fakeSource(),
    });
    expect(withFlag).toBe(0);

    const written = await readFile(
      join(cwd, "apps/client/src/components/ui/widget.tsx"),
      "utf8",
    );
    expect(written).toBe("export {};\n");
  });

  test("noManifest skips the requiresModules check too, since it can't be verified", async () => {
    const code = await componentAddCommand({
      names: ["sprocket"],
      force: false,
      cwd,
      noManifest: true,
      source: fakeSourceWithModuleRequirement(),
    });
    expect(code).toBe(0);
  });

  test("adds every named item, resolving a shared prerequisite once", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const formatted: string[][] = [];
    const code = await componentAddCommand({
      names: ["gadget", "widget", "gadget"],
      force: false,
      cwd,
      source: fakeSourceWithRequires(),
      format: async (_dir, paths) => {
        formatted.push([...paths]);
      },
    });
    expect(code).toBe(0);
    expect(formatted).toEqual([
      [
        "apps/client/src/components/ui/gadget.tsx",
        "apps/client/src/components/ui/widget.tsx",
      ],
    ]);
    const widget = await readFile(
      join(cwd, "apps/client/src/components/ui/widget.tsx"),
      "utf8",
    );
    expect(widget).toBe("export {};\n");
  });

  test("an unknown name among several writes nothing", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["widget", "nope"],
      force: false,
      cwd,
      source: fakeSource(),
    });
    expect(code).toBe(2);
    expect(
      await Bun.file(
        join(cwd, "apps/client/src/components/ui/widget.tsx"),
      ).exists(),
    ).toBe(false);
  });

  test("one already-present name among several writes nothing", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    await mkdir(join(cwd, "apps/client/src/components/ui"), {
      recursive: true,
    });
    await writeFile(
      join(cwd, "apps/client/src/components/ui/widget.tsx"),
      "// mine\n",
    );
    const code = await componentAddCommand({
      names: ["gadget", "widget"],
      force: false,
      cwd,
      source: fakeSourceWithRequires(),
    });
    expect(code).toBe(1);
    expect(
      await Bun.file(
        join(cwd, "apps/client/src/components/ui/gadget.tsx"),
      ).exists(),
    ).toBe(false);
  });

  test("two named items writing the same file write nothing", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const clash: RegistrySource = {
      ...fakeSource(),
      async item(id) {
        if (id !== "widget" && id !== "twin") return undefined;
        return {
          id,
          name: id,
          description: id,
          dependencies: [],
          files: [
            { target: `src/components/ui/${id}.tsx`, content: "export {};\n" },
            { target: "src/components/ui/shared.tsx", content: `// ${id}\n` },
          ],
        };
      },
    };
    const code = await componentAddCommand({
      names: ["widget", "twin"],
      force: false,
      cwd,
      source: clash,
    });
    expect(code).toBe(1);
    expect(
      await Bun.file(
        join(cwd, "apps/client/src/components/ui/widget.tsx"),
      ).exists(),
    ).toBe(false);
  });

  test("copied files go through the project's biome check", async () => {
    await writeManifest({
      ui: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    await writeFile(join(cwd, "biome.json"), "{}\n");
    const code = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      source: fakeSource(),
      format: copiedFormatter(async (cmd, args) => {
        calls.push([cmd, ...args]);
        return { stdout: "", stderr: "", exitCode: 0 };
      }),
    });
    expect(code).toBe(0);
    expect(calls).toEqual([
      [
        "bunx",
        "@biomejs/biome",
        "check",
        "--write",
        "--files-ignore-unknown=true",
        "--no-errors-on-unmatched",
        "apps/client/src/components/ui/widget.tsx",
      ],
    ]);
  });

  test("noManifest still respects an existing manifest's own answer, not just its absence", async () => {
    await writeManifest({
      base: { version: "0.1.0", appliedAt: "2026-08-23T00:00:00.000Z" },
    });
    const code = await componentAddCommand({
      names: ["widget"],
      force: false,
      cwd,
      noManifest: true,
      source: fakeSource(),
    });
    expect(code).toBe(1);
  });
});
