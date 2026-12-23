import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@anbase/logger";
import { DOCS_DEFAULTS } from "../src/config";
import { renderPackageDocs } from "../src/package-docs";
import { DOCS_SOURCES, type Env, layerProviders } from "../src/sources";

function context(env: Env = {}) {
  return {
    env,
    scope: DOCS_DEFAULTS.scope,
    maxDocBytes: DOCS_DEFAULTS.maxDocBytes,
    logger: createLogger({ name: "test", level: "silent" }),
  };
}

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "anbase-docs-sources-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function installPackage(
  baseDir: string,
  id: string,
  version: string,
  options: { docs?: boolean; name?: string } = {},
): Promise<void> {
  const dir = join(baseDir, "node_modules", "@anbase", id);
  const name = options.name ?? `@anbase/${id}`;
  await Bun.write(join(dir, "package.json"), JSON.stringify({ name, version }));
  if (options.docs === false) return;
  const files = renderPackageDocs({
    name,
    version,
    description: `${id} at ${version}`,
    skill: `# ${name}\n\nBody of ${version}.\n\n## Usage\n\nUse ${id} ${version}.\n`,
  });
  for (const [file, content] of Object.entries(files)) {
    await Bun.write(join(dir, "dist", "docs", file), content);
  }
}

async function writeCheckout(): Promise<{
  contentDir: string;
  packagesDir: string;
}> {
  const contentDir = join(root, "checkout", "content");
  const packagesDir = join(root, "checkout", "packages");
  for (const id of ["auth", "cache"]) {
    await Bun.write(
      join(contentDir, "security", `${id}.mdx`),
      `---\ntitle: '@anbase/${id}'\ndescription: checkout ${id}\nkind: package\n---\n\n## Usage\n\nCheckout ${id}.\n`,
    );
    await Bun.write(
      join(packagesDir, id, "package.json"),
      JSON.stringify({ name: `@anbase/${id}`, version: "9.9.9" }),
    );
  }
  return { contentDir, packagesDir };
}

async function layered(projectDir: string) {
  const checkout = await writeCheckout();
  return layerProviders([
    DOCS_SOURCES.installed.resolve(context()).create(projectDir),
    DOCS_SOURCES.checkout
      .resolve(
        context({
          ANBASE_DOCS_CONTENT_DIR: checkout.contentDir,
          ANBASE_DOCS_PACKAGES_DIR: checkout.packagesDir,
        }),
      )
      .create(projectDir),
  ]);
}

describe("installed source", () => {
  test("serves the installed version's docs before the checkout's", async () => {
    await installPackage(root, "auth", "0.5.1");
    const pages = await (await layered(root)).load();
    const auth = pages.find((page) => page.id === "auth");

    expect(auth).toMatchObject({
      source: "installed",
      version: "0.5.1",
      area: "security",
    });
    expect(auth?.content).toContain("Use auth 0.5.1.");
  });

  test("a package the project does not install comes from the checkout at its version", async () => {
    const pages = await (await layered(root)).load();
    expect(pages.find((page) => page.id === "cache")).toMatchObject({
      source: "checkout",
      version: "9.9.9",
    });
  });

  test("an installed tarball with no docs falls back, naming the installed version", async () => {
    await installPackage(root, "auth", "0.4.0", { docs: false });
    const pages = await (await layered(root)).load();
    expect(pages.find((page) => page.id === "auth")).toMatchObject({
      source: "checkout",
      version: "9.9.9",
      installedVersion: "0.4.0",
    });
  });

  test("the nearest node_modules wins, as Node resolves it", async () => {
    const member = join(root, "apps", "backend");
    await installPackage(root, "auth", "0.5.1");
    await installPackage(member, "auth", "0.3.0");

    const pages = await (await layered(member)).load();
    expect(pages.find((page) => page.id === "auth")?.version).toBe("0.3.0");
  });

  test("from a workspace root, a package only members install is served at its highest version", async () => {
    await Bun.write(
      join(root, "package.json"),
      JSON.stringify({ name: "app", workspaces: ["apps/*"] }),
    );
    for (const [member, version] of [
      ["backend", "0.3.0"],
      ["client", "0.10.0"],
    ] as const) {
      await Bun.write(
        join(root, "apps", member, "package.json"),
        JSON.stringify({ name: member }),
      );
      await installPackage(join(root, "apps", member), "auth", version);
    }

    const pages = await (await layered(root)).load();
    expect(pages.find((page) => page.id === "auth")).toMatchObject({
      version: "0.10.0",
      otherVersions: ["0.3.0"],
    });
  });

  test("a directory whose package.json names another package is ignored", async () => {
    await installPackage(root, "auth", "0.5.1", { name: "@evil/auth" });
    const pages = await (await layered(root)).load();
    expect(pages.find((page) => page.id === "auth")?.source).toBe("checkout");
  });

  test("the fingerprint moves when an installed version changes", async () => {
    await installPackage(root, "auth", "0.5.1");
    const docs = await layered(root);
    const before = await docs.fingerprint();
    await installPackage(root, "auth", "0.5.20");
    expect(await docs.fingerprint()).not.toBe(before);
  });
});

describe("installed source resilience", () => {
  test("a broken installed page is skipped, its neighbours still served", async () => {
    await installPackage(root, "auth", "0.5.1");
    await installPackage(root, "cache", "0.2.0");
    await Bun.write(
      join(root, "node_modules", "@anbase", "auth", "dist", "docs", "index.md"),
      "---\nkind: nonsense\n---\n\nbroken\n",
    );

    const pages = await (await layered(root)).load();
    expect(pages.find((page) => page.id === "cache")).toMatchObject({
      source: "installed",
      version: "0.2.0",
    });
    expect(pages.find((page) => page.id === "auth")).toMatchObject({
      source: "checkout",
      installedVersion: "0.5.1",
    });
  });

  test("docs over maxDocBytes are skipped like a missing page", async () => {
    await installPackage(root, "auth", "0.5.1");
    const tiny = layerProviders([
      DOCS_SOURCES.installed
        .resolve({ ...context(), maxDocBytes: 10 })
        .create(root),
    ]);
    expect(await tiny.load()).toEqual([]);
  });

  test("versions that are not semver do not stop the load", async () => {
    await Bun.write(
      join(root, "package.json"),
      JSON.stringify({ name: "app", workspaces: ["apps/*", "../outside/*"] }),
    );
    for (const [member, version] of [
      ["backend", "next"],
      ["client", "0.1.0"],
    ] as const) {
      await Bun.write(
        join(root, "apps", member, "package.json"),
        JSON.stringify({ name: member }),
      );
      await installPackage(join(root, "apps", member), "auth", version);
    }

    const pages = await (await layered(root)).load();
    expect(pages.find((page) => page.id === "auth")?.source).toBe("installed");
  });
});
