import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { exec, readManifest, writeManifest } from "@anbase/scaffold";
import { doctorCommand } from "../src/commands/doctor";
import {
  BASE_VERSION,
  COPY_DIR,
  LATEST,
  linkInstalledCopy,
  PKG,
  type Recorded,
  recordingRunner,
  release,
  SOURCE,
  writeJson,
  writeText,
} from "./support/eject-fixture";
import { EDITED, useEjectHarness } from "./support/eject-harness";

const h = useEjectHarness();

describe("anbase eject", () => {
  test("copies the installed version's source into a workspace member with the same name", async () => {
    const backendSource = readFileSync(
      join(h.cwd, "apps/backend/src/index.ts"),
      "utf8",
    );
    expect(await h.eject()).toBe(0);

    const copy = h.readJson(`${COPY_DIR}/package.json`);
    expect(copy.name).toBe(PKG);
    expect(copy.version).toBe(BASE_VERSION);
    expect(copy.exports).toEqual({
      ".": { types: "./src/index.ts", default: "./src/index.ts" },
    });
    expect(copy.main).toBe("./src/index.ts");
    expect(copy.scripts).toEqual({ typecheck: "tsc --noEmit" });
    expect(copy.devDependencies).toEqual({ "@anbase/config": "0.2.0" });
    expect(readFileSync(join(h.cwd, COPY_DIR, "src/index.ts"), "utf8")).toBe(
      SOURCE,
    );
    expect(existsSync(join(h.cwd, "packages/anbase-other"))).toBe(false);

    expect(h.readJson("package.json").overrides).toEqual({
      [PKG]: "workspace:*",
    });
    expect(h.readJson("apps/backend/package.json").dependencies).toEqual({
      [PKG]: "workspace:*",
    });
    expect(readFileSync(join(h.cwd, "apps/backend/src/index.ts"), "utf8")).toBe(
      backendSource,
    );

    const manifest = await readManifest(h.cwd);
    const entry = manifest?.ejected?.[PKG];
    expect(entry).toMatchObject({
      version: BASE_VERSION,
      integrity: "sha512-fixture==",
      dir: COPY_DIR,
      source: "local-checkout",
      repo: h.repo,
      exports: "source",
      pinned: true,
    });
    expect(entry?.gitRef).toMatch(/^[0-9a-f]{40}$/);
    expect(manifest?.pinned).toEqual([PKG]);
    expect(h.recorded.commands).toContainEqual(["bun", "install"]);
  });

  test("records the release commit of the installed version, not the newest one", async () => {
    expect(await h.eject({ source: "git-ref", repo: `file://${h.repo}` })).toBe(
      0,
    );
    const tagged = (
      await exec("git", ["rev-parse", `${PKG}@${BASE_VERSION}^{commit}`], {
        cwd: h.repo,
        silent: true,
      })
    ).stdout.trim();
    expect((await readManifest(h.cwd))?.ejected?.[PKG]?.gitRef).toBe(tagged);
  });

  test("--exports dist keeps the published entries and build script", async () => {
    expect(await h.eject({ exports: "dist" })).toBe(0);
    const copy = h.readJson(`${COPY_DIR}/package.json`);
    expect(copy.exports).toEqual({
      ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
    });
    expect(copy.scripts?.build).toBe("bash ../../scripts/build-package.sh .");
  });

  test("--dir and --no-pin are honoured", async () => {
    expect(
      await h.eject({ dir: "packages/vendored-{{name}}", pin: false }),
    ).toBe(0);
    expect(
      existsSync(join(h.cwd, "packages/vendored-errors/src/index.ts")),
    ).toBe(true);
    const manifest = await readManifest(h.cwd);
    expect(manifest?.pinned).toBeUndefined();
    expect(manifest?.ejected?.[PKG]?.dir).toBe("packages/vendored-errors");
  });

  test("refuses a missing release tag and names the backfill, writing nothing", async () => {
    await exec("git", ["tag", "-d", `${PKG}@${BASE_VERSION}`], {
      cwd: h.repo,
      silent: true,
    });
    expect(await h.eject({ source: "git-ref", repo: `file://${h.repo}` })).toBe(
      1,
    );
    expect(h.output()).toContain("tags:backfill --apply");
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
    expect((await readManifest(h.cwd))?.ejected).toBeUndefined();
  });

  test("refuses names outside the scope, paths outside the project and helper transports", async () => {
    expect(await h.eject({ packageName: "zod/../x" })).toBe(1);
    expect(await h.eject({ dir: "../outside" })).toBe(1);
    expect(
      await h.eject({
        source: "git-ref",
        repo: "ext::sh -c touch% /tmp/pwned",
      }),
    ).toBe(1);
    expect(await h.eject({ dir: "vendor/errors" })).toBe(1);
    const secret = "https://me:s3cret@github.com/anbturki/anbase.git";
    expect(await h.eject({ source: "git-ref", repo: secret })).toBe(1);
    expect(h.output()).toContain("must not carry credentials");
    expect(h.output()).not.toContain("s3cret");
    expect(h.output()).toContain("not covered by the root package.json");
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
  });

  test("--dry-run writes nothing", async () => {
    expect(await h.eject({ dryRun: true })).toBe(0);
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
    expect(h.readJson("package.json").overrides).toBeUndefined();
  });
});

describe("anbase upstream", () => {
  test("patch-file writes a patch in the anbase layout that git apply takes there", async () => {
    await h.eject();
    h.editCopy();
    expect(await h.upstream({ delivery: "patch-file" })).toBe(0);
    const patchPath = join(h.cwd, ".anbase/patches/errors@0.3.2.patch");
    const patch = readFileSync(patchPath, "utf8");
    expect(patch).toContain("a/packages/errors/src/index.ts");
    expect(patch).not.toContain("package.json");

    await exec("git", ["checkout", "--quiet", `${PKG}@${BASE_VERSION}`], {
      cwd: h.repo,
      silent: true,
    });
    const check = await exec("git", ["apply", "--check", patchPath], {
      cwd: h.repo,
      silent: true,
    });
    expect(check.exitCode).toBe(0);
  });

  test("a file the project's git ignores never reaches the patch", async () => {
    await h.eject();
    h.editCopy();
    await exec("git", ["init", "--quiet"], { cwd: h.cwd, silent: true });
    writeText(join(h.cwd, ".gitignore"), ".dev.vars\n");
    writeText(join(h.cwd, COPY_DIR, ".dev.vars"), "API_KEY=secret-value\n");
    expect(await h.upstream({ delivery: "patch-file" })).toBe(0);
    const patch = readFileSync(
      join(h.cwd, ".anbase/patches/errors@0.3.2.patch"),
      "utf8",
    );
    expect(patch).toContain("a/packages/errors/src/index.ts");
    expect(patch).not.toContain(".dev.vars");
    expect(patch).not.toContain("secret-value");
  });

  test("a project edit to package.json is upstreamed without eject's own changes", async () => {
    await h.eject();
    await exec("bun", ["pm", "pkg", "set", "description=Errors, extended"], {
      cwd: join(h.cwd, COPY_DIR),
      silent: true,
    });
    expect(await h.upstream({ delivery: "patch-file" })).toBe(0);
    const patch = readFileSync(
      join(h.cwd, ".anbase/patches/errors@0.3.2.patch"),
      "utf8",
    );
    expect(patch).toContain('+  "description": "Errors, extended"');
    expect(patch).not.toContain("./src/index.ts");
    expect(patch).not.toContain('"0.2.0"');
    expect(patch).not.toContain('-    "build"');
  });

  test("an unchanged copy has nothing to upstream", async () => {
    await h.eject();
    expect(await h.upstream({ delivery: "patch-file" })).toBe(0);
    expect(h.output()).toContain("has no changes");
    expect(existsSync(join(h.cwd, ".anbase/patches"))).toBe(false);
  });

  test("github-pr pushes a branch on the release commit and opens the pull request with gh", async () => {
    await h.eject();
    h.editCopy();
    expect(await h.upstream()).toBe(0);
    const push = h.recorded.commands.find(
      (c) => c[0] === "git" && c[1] === "push",
    );
    expect(push?.slice(0, 5)).toEqual([
      "git",
      "push",
      "--quiet",
      "--end-of-options",
      "https://github.com/anbturki/anbase.git",
    ]);
    expect(push?.[5]).toMatch(
      /^HEAD:refs\/heads\/upstream\/errors-0\.3\.2-[0-9a-f]{12}$/,
    );
    const branch = push?.[5]?.replace("HEAD:refs/heads/", "");
    const gh = h.recorded.commands.find((c) => c[0] === "gh");
    expect(gh?.slice(0, -1)).toEqual([
      "gh",
      "pr",
      "create",
      "--repo",
      "anbturki/anbase",
      "--base",
      "main",
      "--head",
      String(branch),
      "--title",
      "@anbase/errors: changes made in a project on 0.3.2",
      "--body-file",
    ]);
    expect(h.output()).toContain("https://github.com/anbturki/anbase/pull/1");
  });

  test("github-pr pushes to a fork and names it in --head", async () => {
    await h.eject();
    h.editCopy();
    expect(
      await h.upstream({
        pushRepo: "someone/anbase",
        branch: "fix/{{name}}",
        baseBranch: "next",
      }),
    ).toBe(0);
    const push = h.recorded.commands.find((c) => c[1] === "push");
    expect(push?.slice(4)).toEqual([
      "https://github.com/someone/anbase.git",
      "HEAD:refs/heads/fix/errors",
    ]);
    const gh = h.recorded.commands.find((c) => c[0] === "gh");
    expect(gh?.slice(5, 9)).toEqual([
      "--base",
      "next",
      "--head",
      "someone:fix/errors",
    ]);
  });

  test("github-issue opens an issue with the patch in its body", async () => {
    await h.eject();
    h.editCopy();
    expect(
      await h.upstream({
        delivery: "github-issue",
        title: "{{name}} at {{version}}",
      }),
    ).toBe(0);
    const gh = h.recorded.commands.find((c) => c[0] === "gh");
    expect(gh?.slice(0, -1)).toEqual([
      "gh",
      "issue",
      "create",
      "--repo",
      "anbturki/anbase",
      "--title",
      "errors at 0.3.2",
      "--body-file",
    ]);
  });

  test("an unknown delivery or template placeholder is refused", async () => {
    await h.eject();
    h.editCopy();
    expect(await h.upstream({ delivery: "email" })).toBe(1);
    expect(await h.upstream({ title: "{{nope}}" })).toBe(1);
    expect(h.recorded.commands.some((c) => c[0] === "gh")).toBe(false);
  });
});

async function releaseWithChange(version: string): Promise<void> {
  writeJson(join(h.repo, "packages/errors/package.json"), {
    ...JSON.parse(
      readFileSync(join(h.repo, "packages/errors/package.json"), "utf8"),
    ),
    version,
  });
  writeText(join(h.repo, "packages/errors/src/index.ts"), EDITED);
  await release(h.repo, version);
}

describe("anbase reattach", () => {
  test("refuses while the target release lacks the local change, and changes nothing", async () => {
    await h.eject();
    h.editCopy();
    expect(await h.reattach({ to: LATEST })).toBe(1);
    expect(h.output()).toContain("does not hold every change");
    expect(h.output()).toContain("[app]");
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(true);
    expect((await readManifest(h.cwd))?.ejected?.[PKG]).toBeDefined();
  });

  test("returns to the published version once a release holds the change", async () => {
    await h.eject();
    h.editCopy();
    await releaseWithChange("0.4.1");
    h.recorded = recordingRunner({ latest: "0.4.1" });
    const copyAtInstall: boolean[] = [];
    const run: Recorded["runner"] = (cmd, args, opts) => {
      if (cmd === "bun" && args[0] === "install")
        copyAtInstall.push(existsSync(join(h.cwd, COPY_DIR)));
      return h.recorded.runner(cmd, args, opts);
    };
    expect(await h.reattach({ run })).toBe(0);
    expect(copyAtInstall).toEqual([true, false, false]);
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
    expect(h.readJson("package.json").overrides).toBeUndefined();
    expect(h.readJson("apps/backend/package.json").dependencies).toEqual({
      [PKG]: "^0.4.1",
    });
    const manifest = await readManifest(h.cwd);
    expect(manifest?.ejected).toBeUndefined();
    expect(manifest?.pinned).toBeUndefined();
  });

  test("--force reattaches without the change, printing what is dropped", async () => {
    await h.eject();
    h.editCopy();
    expect(await h.reattach({ to: LATEST, force: true })).toBe(0);
    expect(h.output()).toContain("--force drops them");
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
  });
});

describe("anbase reattach safety", () => {
  test("refuses to delete a directory that holds another package", async () => {
    await h.eject();
    const manifest = await readManifest(h.cwd);
    const entry = manifest?.ejected?.[PKG];
    if (!manifest || !entry)
      throw new Error("eject did not record the package");
    manifest.ejected = { [PKG]: { ...entry, dir: "apps/backend" } };
    await writeManifest(h.cwd, manifest);
    expect(await h.reattach({ to: BASE_VERSION, force: true })).toBe(1);
    expect(h.output()).toContain("refusing to delete it");
    expect(existsSync(join(h.cwd, "apps/backend/package.json"))).toBe(true);
  });

  test("refuses a recorded dir that is a link to the project root", async () => {
    await h.eject();
    symlinkSync(h.cwd, join(h.cwd, "root-link"));
    const manifest = await readManifest(h.cwd);
    const entry = manifest?.ejected?.[PKG];
    if (!manifest || !entry)
      throw new Error("eject did not record the package");
    manifest.ejected = { [PKG]: { ...entry, dir: "root-link" } };
    await writeManifest(h.cwd, manifest);
    expect(await h.reattach({ to: BASE_VERSION, force: true })).toBe(1);
    expect(h.output()).toContain("is the project root");
    expect(existsSync(join(h.cwd, "package.json"))).toBe(true);
  });
});

describe("anbase doctor and ejected packages", () => {
  const AUTH = "node_modules/@anbase/auth";

  function installAuth(manifest: Record<string, unknown>): void {
    writeJson(join(h.cwd, AUTH, "package.json"), {
      name: "@anbase/auth",
      version: "0.9.0",
      ...manifest,
    });
    const backend = h.readJson("apps/backend/package.json");
    writeJson(join(h.cwd, "apps/backend/package.json"), {
      ...backend,
      dependencies: { ...backend.dependencies, "@anbase/auth": "0.9.0" },
    });
  }

  test("reports base, latest and local edits, and passes while every dependent resolves the copy", async () => {
    await h.eject();
    linkInstalledCopy(h.cwd);
    installAuth({ peerDependencies: { [PKG]: "^0.3.0" } });
    h.editCopy();
    expect(
      await doctorCommand({ cwd: h.cwd, modules: [], run: h.recorded.runner }),
    ).toBe(0);
    const out = h.output();
    expect(out).toContain(`${PKG} in ${COPY_DIR}`);
    expect(out).toContain(`base: ${BASE_VERSION}`);
    expect(out).toContain(`latest published: ${LATEST}`);
    expect(out).toContain("changed since eject");
    expect(out).toContain("dependents resolving the copy: 2");
  });

  test("fails when an installed dependent resolves a second copy", async () => {
    await h.eject();
    linkInstalledCopy(h.cwd);
    installAuth({ dependencies: { [PKG]: "^0.4.0" } });
    writeJson(join(h.cwd, AUTH, `node_modules/${PKG}/package.json`), {
      name: PKG,
      version: "0.4.0",
    });
    expect(
      await doctorCommand({ cwd: h.cwd, modules: [], run: h.recorded.runner }),
    ).toBe(1);
    expect(h.output()).toContain(
      `${AUTH} resolves ${AUTH}/node_modules/${PKG}, a second copy`,
    );
  });

  test("a store entry no workspace reaches any more is not reported", async () => {
    await h.eject();
    linkInstalledCopy(h.cwd);
    const stale = "node_modules/.bun/@anbase+auth@0.9.0+old/node_modules";
    writeJson(join(h.cwd, stale, "@anbase/auth/package.json"), {
      name: "@anbase/auth",
      version: "0.9.0",
      peerDependencies: { [PKG]: "^0.3.0" },
    });
    writeJson(join(h.cwd, stale, `${PKG}/package.json`), {
      name: PKG,
      version: BASE_VERSION,
      main: "./index.js",
    });
    writeText(join(h.cwd, stale, `${PKG}/index.js`), "export {};\n");
    expect(
      await doctorCommand({ cwd: h.cwd, modules: [], run: h.recorded.runner }),
    ).toBe(0);
    expect(h.output()).not.toContain("second copy");
  });

  test("an unreachable registry is reported, not fatal", async () => {
    await h.eject();
    linkInstalledCopy(h.cwd);
    const failing = recordingRunner();
    const runner: typeof failing.runner = async (cmd, args, opts) => {
      if (cmd === "bun" && args[0] === "info") return exec("false", [], opts);
      return failing.runner(cmd, args, opts);
    };
    expect(await doctorCommand({ cwd: h.cwd, modules: [], run: runner })).toBe(
      0,
    );
    expect(h.output()).toContain("latest published: unknown");
  });
});
