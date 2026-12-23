import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { WORKSPACE_MANAGER } from "@anbase/scaffold";
import { defaultRunner } from "../src/eject/run";
import { createWorkspaceManager } from "../src/eject/workspace-manager";

let parent: string;
let project: string;

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

beforeAll(() => {
  parent = realpathSync(mkdtempSync(join(tmpdir(), "anbase-workspace-mgr-")));
  project = join(parent, "project");
  writeJson(join(project, "package.json"), {
    name: "root",
    workspaces: ["apps/*"],
  });
  for (const app of ["api", "web"]) {
    writeJson(join(project, "apps", app, "package.json"), { name: app });
  }
  writeJson(join(project, "apps/api/node_modules/@anbase/db/package.json"), {
    name: "@anbase/db",
  });
  writeJson(join(project, "node_modules/@anbase/db/package.json"), {
    name: "@anbase/db",
  });
  writeJson(join(parent, "node_modules/@anbase/above/package.json"), {
    name: "@anbase/above",
  });
  const store = join(project, "node_modules/.bun/@anbase+env/node_modules");
  writeJson(join(store, "@anbase/env/package.json"), { name: "@anbase/env" });
  mkdirSync(join(project, "apps/web/node_modules/@anbase"), {
    recursive: true,
  });
  symlinkSync(
    join(store, "@anbase/env"),
    join(project, "apps/web/node_modules/@anbase/env"),
  );
});

afterAll(() => {
  rmSync(parent, { recursive: true, force: true });
});

describe("bun workspace manager: workspaces and resolve", () => {
  const manager = () =>
    createWorkspaceManager(WORKSPACE_MANAGER.bun, project, defaultRunner);

  test("lists every workspace, the root first", async () => {
    expect(await manager().workspaces()).toEqual([".", "apps/api", "apps/web"]);
  });

  test("resolves the nearest install, walking up to the root", async () => {
    expect(await manager().resolve("@anbase/db", "apps/api")).toBe(
      "apps/api/node_modules/@anbase/db",
    );
    expect(await manager().resolve("@anbase/db", "apps/web")).toBe(
      "node_modules/@anbase/db",
    );
  });

  test("returns a linked install by its link, not its target", async () => {
    expect(await manager().resolve("@anbase/env", "apps/web")).toBe(
      "apps/web/node_modules/@anbase/env",
    );
  });

  test("never looks above the project root", async () => {
    expect(await manager().resolve("@anbase/above", ".")).toBeUndefined();
  });

  test("a workspace given outside the project resolves nothing; one given absolute inside it resolves", async () => {
    expect(await manager().resolve("@anbase/above", "..")).toBeUndefined();
    expect(
      await manager().resolve("@anbase/db", join(project, "apps/api")),
    ).toBe("apps/api/node_modules/@anbase/db");
  });

  test("a name that is not a package name resolves to nothing", async () => {
    expect(
      await manager().resolve("@anbase/../../apps/api", "."),
    ).toBeUndefined();
  });
});
