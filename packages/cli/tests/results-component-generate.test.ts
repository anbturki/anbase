import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MANIFEST_VERSION } from "@anbase/scaffold";
import { onlyEnvelope, runCli, treeOf } from "./support/json-cli";

const APPLIED = { version: "0.1.0", appliedAt: "2026-10-05T00:00:00.000Z" };
const COMBOBOX = "apps/client/src/components/ui/combobox.tsx";
const COMMAND = "apps/client/src/components/ui/command.tsx";
const MAGIC_LINK = "apps/client/src/components/auth/magic-link-form.tsx";

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "anbase-results-")));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeManifest(modules: readonly string[]): void {
  mkdirSync(join(dir, ".anbase"), { recursive: true });
  writeFileSync(
    join(dir, ".anbase/manifest.json"),
    JSON.stringify({
      version: MANIFEST_VERSION,
      scope: "@test",
      appName: "test",
      preset: "web",
      createdAt: APPLIED.appliedAt,
      modules: Object.fromEntries(modules.map((id) => [id, APPLIED])),
    }),
  );
}

describe("component add", () => {
  test("--dry-run --json lists components, prerequisites and installs, writes nothing", async () => {
    writeManifest(["ui"]);
    const before = treeOf(dir);
    const result = await runCli(
      ["component", "add", "combobox", "--dry-run", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toMatchObject({
      ok: true,
      command: "component",
      data: {
        components: [
          { id: "command", files: [COMMAND], prerequisite: true },
          { id: "combobox", files: [COMBOBOX] },
        ],
        dependencies: expect.arrayContaining(["cmdk@^1.1.1"]),
        dryRun: true,
      },
    });
    expect(treeOf(dir)).toEqual(before);
  });

  test("--dry-run prints what it would add and writes nothing", async () => {
    writeManifest(["ui"]);
    const before = treeOf(dir);
    const result = await runCli(
      ["component", "add", "combobox", "--dry-run"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(result.stdout).toContain('Would add prerequisite "command":');
    expect(result.stdout).toContain(`  ${COMBOBOX}`);
    expect(result.stdout).toContain("Dry run: nothing written.");
    expect(treeOf(dir)).toEqual(before);
  });

  test("a present prerequisite is reported as skipped", async () => {
    writeManifest(["ui"]);
    mkdirSync(join(dir, "apps/client/src/components/ui"), { recursive: true });
    writeFileSync(join(dir, COMMAND), "export {};\n");
    const result = await runCli(
      ["component", "add", "combobox", "--dry-run", "--json"],
      dir,
    );
    expect(onlyEnvelope(result)).toMatchObject({
      data: {
        components: [{ id: "combobox", files: [COMBOBOX] }],
        skipped: ["command"],
      },
    });
  });

  test("applied --json writes the files and returns applied", async () => {
    writeManifest(["ui", "auth", "forms"]);
    const result = await runCli(
      ["component", "add", "magic-link-form", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toEqual({
      v: 1,
      ok: true,
      command: "component",
      data: {
        components: [{ id: "magic-link-form", files: [MAGIC_LINK] }],
        applied: true,
      },
    });
    expect(existsSync(join(dir, MAGIC_LINK))).toBe(true);
  });

  test("a present file without --force is a FILE_CONFLICT naming it", async () => {
    writeManifest(["ui", "auth", "forms"]);
    mkdirSync(join(dir, "apps/client/src/components/auth"), {
      recursive: true,
    });
    writeFileSync(join(dir, MAGIC_LINK), "mine\n");
    const result = await runCli(
      ["component", "add", "magic-link-form", "--json"],
      dir,
    );
    expect(result.exit).toBe(1);
    expect(result.stderr).toBe("");
    expect(onlyEnvelope(result)).toMatchObject({
      ok: false,
      error: { code: "FILE_CONFLICT", param: "--force" },
      data: { existing: [MAGIC_LINK] },
    });
  });
});

describe("component add dependencies", () => {
  const SONNER = "apps/client/src/components/ui/sonner.tsx";
  const CLIENT_MANIFEST = "apps/client/package.json";

  function writeClientManifest(dependencies: Record<string, string>): string {
    mkdirSync(join(dir, "apps/client"), { recursive: true });
    const text = `${JSON.stringify({ name: "client", dependencies }, null, 2)}\n`;
    writeFileSync(join(dir, CLIENT_MANIFEST), text);
    return text;
  }

  test("a package the client already declares is left at its own range", async () => {
    writeManifest(["ui"]);
    writeClientManifest({ sonner: "^2.1.0" });
    const result = await runCli(
      ["component", "add", "sonner", "--dry-run", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toMatchObject({
      data: { dependencies: ["next-themes@0.4.6"], declared: ["sonner"] },
    });
  });

  test("an applied run installs nothing the client already declares", async () => {
    writeManifest(["ui"]);
    const before = writeClientManifest({
      sonner: "^2.1.0",
      "next-themes": "^0.4.6",
    });
    const result = await runCli(
      ["component", "add", "sonner", "--skip-format", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toMatchObject({
      data: { applied: true, declared: ["sonner", "next-themes"] },
    });
    expect(existsSync(join(dir, SONNER))).toBe(true);
    expect(readFileSync(join(dir, CLIENT_MANIFEST), "utf8")).toBe(before);
  });

  test("--dependency replaces the registry's spec for that package", async () => {
    writeManifest(["ui"]);
    const result = await runCli(
      [
        "component",
        "add",
        "sonner",
        "--dependency",
        "sonner@^2.1.0",
        "--dry-run",
        "--json",
      ],
      dir,
    );
    expect(onlyEnvelope(result)).toMatchObject({
      data: {
        dependencies: ["sonner@^2.1.0", "next-themes@0.4.6"],
        overrides: ["sonner@^2.1.0"],
      },
    });
  });

  test("--dependency moves a package the client already declares", async () => {
    writeManifest(["ui"]);
    writeClientManifest({ sonner: "^2.0.0" });
    const result = await runCli(
      [
        "component",
        "add",
        "sonner",
        "--dependency",
        "sonner@^2.1.0",
        "--dry-run",
        "--json",
      ],
      dir,
    );
    expect(onlyEnvelope(result)).toMatchObject({
      data: { dependencies: ["sonner@^2.1.0", "next-themes@0.4.6"] },
    });
  });

  test.each([
    [["vaul@1.1.2"]],
    [["sonner"]],
    [["sonner@latest"]],
    [["sonner@^2.1.0", "sonner@^2.2.0"]],
  ])(
    "--dependency %p, which these components cannot use, is refused",
    async (overrides) => {
      writeManifest(["ui"]);
      const before = treeOf(dir);
      const flags = overrides.flatMap((entry) => ["--dependency", entry]);
      const result = await runCli(
        ["component", "add", "sonner", ...flags, "--json"],
        dir,
      );
      expect(result.exit).toBe(2);
      expect(onlyEnvelope(result)).toMatchObject({
        ok: false,
        error: { code: "INVALID_FLAG_VALUE", param: "--dependency" },
      });
      expect(treeOf(dir)).toEqual(before);
    },
  );

  test("a client package.json that is not JSON is INVALID_CONFIG, nothing added", async () => {
    writeManifest(["ui"]);
    mkdirSync(join(dir, "apps/client"), { recursive: true });
    writeFileSync(join(dir, CLIENT_MANIFEST), "{ not json");
    const before = treeOf(dir);
    const result = await runCli(["component", "add", "sonner", "--json"], dir);
    expect(result.exit).toBe(1);
    expect(onlyEnvelope(result)).toMatchObject({
      ok: false,
      error: {
        code: "INVALID_CONFIG",
        hint: "apps/client/package.json is not valid JSON",
      },
    });
    expect(treeOf(dir)).toEqual(before);
  });

  test("--no-install copies the files and installs nothing", async () => {
    writeManifest(["ui"]);
    const before = writeClientManifest({});
    const result = await runCli(
      ["component", "add", "sonner", "--no-install", "--skip-format", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toMatchObject({
      data: {
        applied: true,
        noInstall: true,
        dependencies: ["sonner@2.0.8", "next-themes@0.4.6"],
      },
    });
    expect(existsSync(join(dir, SONNER))).toBe(true);
    expect(readFileSync(join(dir, CLIENT_MANIFEST), "utf8")).toBe(before);
  });

  test("--dry-run prints the declared packages and the no-install note", async () => {
    writeManifest(["ui"]);
    writeClientManifest({ sonner: "^2.1.0" });
    const result = await runCli(
      ["component", "add", "sonner", "--no-install", "--dry-run"],
      dir,
    );
    expect(result.stdout).toContain(
      "Already declared, left as they are: sonner",
    );
    expect(result.stdout).toContain(
      "Not installed (--no-install): next-themes@0.4.6",
    );
  });
});

describe("generate package", () => {
  beforeEach(() => {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "anbase" }),
    );
    mkdirSync(join(dir, "packages"));
    writeFileSync(join(dir, "LICENSE"), "licence text\n");
  });

  test("--dry-run --json lists paths from the repo root, no bodies", async () => {
    const before = treeOf(dir);
    const result = await runCli(
      ["generate", "package", "widgets", "--dry-run", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    const envelope = onlyEnvelope(result);
    expect(envelope).toMatchObject({
      ok: true,
      command: "generate",
      data: {
        name: "widgets",
        dir: "packages/widgets",
        files: expect.arrayContaining([
          "packages/widgets/package.json",
          "packages/widgets/src/index.ts",
        ]),
        dryRun: true,
      },
    });
    expect(envelope).not.toHaveProperty("data.contents");
    expect(treeOf(dir)).toEqual(before);
  });

  test("--detail full adds each file's body", async () => {
    const result = await runCli(
      [
        "generate",
        "package",
        "widgets",
        "--dry-run",
        "--detail",
        "full",
        "--json",
      ],
      dir,
    );
    expect(onlyEnvelope(result)).toMatchObject({
      data: {
        contents: expect.arrayContaining([
          {
            path: "packages/widgets/package.json",
            content: expect.stringContaining('"@anbase/widgets"'),
          },
        ]),
      },
    });
  });

  test("an unknown --detail value is a usage error", async () => {
    const result = await runCli(
      [
        "generate",
        "package",
        "widgets",
        "--dry-run",
        "--detail",
        "all",
        "--json",
      ],
      dir,
    );
    expect(result.exit).toBe(2);
    expect(onlyEnvelope(result)).toMatchObject({
      error: { code: "INVALID_FLAG_VALUE", param: "--detail" },
    });
  });

  test("an existing package is PACKAGE_EXISTS under --json", async () => {
    mkdirSync(join(dir, "packages/widgets"));
    const result = await runCli(
      ["generate", "package", "widgets", "--dry-run", "--json"],
      dir,
    );
    expect(result.exit).toBe(1);
    expect(result.stderr).toBe("");
    expect(onlyEnvelope(result)).toMatchObject({
      error: { code: "PACKAGE_EXISTS" },
      data: { name: "widgets" },
    });
  });
});
