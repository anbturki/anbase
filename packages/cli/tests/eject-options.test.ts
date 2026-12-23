import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { exec, readManifest, writeManifest } from "@anbase/scaffold";
import { doctorCommand } from "../src/commands/doctor";
import { behindBy } from "../src/eject/doctor-report";
import { gitHostOf, githubRepoOf, pushUrlFor } from "../src/eject/names";
import { issueBody } from "../src/eject/upstream/adapters/github-issue";
import {
  BASE_VERSION,
  COPY_DIR,
  linkInstalledCopy,
  PKG,
  type Recorded,
  recordingRunner,
  release,
  writeJson,
  writeText,
} from "./support/eject-fixture";
import { EDITED, useEjectHarness } from "./support/eject-harness";

const h = useEjectHarness();

async function recordedEntry() {
  const manifest = await readManifest(h.cwd);
  const entry = manifest?.ejected?.[PKG];
  if (!manifest || !entry) throw new Error("eject did not record the package");
  return { manifest, entry };
}

async function releaseWithChange(version: string): Promise<void> {
  const path = join(h.repo, "packages/errors/package.json");
  writeJson(path, { ...JSON.parse(readFileSync(path, "utf8")), version });
  writeText(join(h.repo, "packages/errors/src/index.ts"), EDITED);
  await release(h.repo, version);
}

describe("eject is atomic", () => {
  test("a failed install removes the copy and puts package.json back", async () => {
    const failing: Recorded["runner"] = async (cmd, args, opts) => {
      if (cmd === "bun" && args[0] === "install")
        return exec("false", [], opts);
      return h.recorded.runner(cmd, args, opts);
    };
    expect(await h.eject({ run: failing })).toBe(1);
    expect(h.output()).toContain("Nothing was ejected");
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
    expect(h.readJson("package.json").overrides).toBeUndefined();
    expect(h.readJson("apps/backend/package.json").dependencies).toEqual({
      [PKG]: `^${BASE_VERSION}`,
    });
    expect((await readManifest(h.cwd))?.ejected).toBeUndefined();
  });

  test("a failed copy touches no package.json", async () => {
    const packagesDir = join(h.cwd, "packages");
    const before = readFileSync(join(h.cwd, "apps/backend/package.json"));
    mkdirSync(packagesDir, { recursive: true });
    chmodSync(packagesDir, 0o555);
    try {
      await expect(h.eject()).rejects.toThrow("EACCES");
    } finally {
      chmodSync(packagesDir, 0o755);
    }
    const pkgEdits = h.recorded.commands.filter(
      ([cmd, sub]) => cmd === "bun" && sub === "pm",
    );
    expect(pkgEdits).toEqual([]);
    expect(readFileSync(join(h.cwd, "apps/backend/package.json"))).toEqual(
      before,
    );
  });

  test("a failure after the install is undone in the detach order", async () => {
    const manifestFile = join(h.cwd, ".anbase/manifest.json");
    const lockManifest: Recorded["runner"] = async (cmd, args, opts) => {
      const result = await h.recorded.runner(cmd, args, opts);
      if (cmd === "bun" && args[0] === "install")
        chmodSync(manifestFile, 0o444);
      return result;
    };
    try {
      await expect(h.eject({ run: lockManifest })).rejects.toThrow("EACCES");
    } finally {
      chmodSync(manifestFile, 0o644);
    }
    const installs = h.recorded.commands.filter(
      ([cmd, sub]) => cmd === "bun" && sub === "install",
    );
    expect(installs).toHaveLength(4);
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
    expect(h.readJson("package.json").overrides).toBeUndefined();
    expect(h.readJson("apps/backend/package.json").dependencies).toEqual({
      [PKG]: `^${BASE_VERSION}`,
    });
  });

  test("an undo that fails still reports the original failure", async () => {
    let installFailed = false;
    const failing: Recorded["runner"] = async (cmd, args, opts) => {
      if (cmd === "bun" && args[0] === "install") {
        installFailed = true;
        return exec("false", [], opts);
      }
      if (installFailed && cmd === "bun" && args[0] === "pm")
        return exec("false", [], opts);
      return h.recorded.runner(cmd, args, opts);
    };
    expect(await h.eject({ run: failing })).toBe(1);
    expect(h.output()).toContain("Undoing the eject also failed");
    expect(h.output()).toMatch(/^error Command failed/m);
  });

  test("refuses when the root already has an entry for the package", async () => {
    const root = h.readJson("package.json");
    writeJson(join(h.cwd, "package.json"), {
      ...root,
      overrides: { [PKG]: "0.3.1" },
    });
    expect(await h.eject()).toBe(1);
    expect(h.output()).toContain(`already has overrides.${PKG}`);
    expect(h.readJson("package.json").overrides).toEqual({ [PKG]: "0.3.1" });
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
  });
});

describe("--link", () => {
  test("resolutions is written, recorded and removed by reattach", async () => {
    expect(await h.eject({ link: "resolutions" })).toBe(0);
    expect(h.readJson("package.json").resolutions).toEqual({
      [PKG]: "workspace:*",
    });
    expect(h.readJson("package.json").overrides).toBeUndefined();
    expect((await recordedEntry()).entry.link).toBe("resolutions");
    expect(await h.reattach({ to: BASE_VERSION })).toBe(0);
    expect(h.readJson("package.json").resolutions).toBeUndefined();
  });

  test("an unknown link or manager is refused", async () => {
    expect(await h.eject({ link: "patches" })).toBe(1);
    expect(await h.eject({ manager: "npm" })).toBe(1);
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
  });
});

describe("reattach never deletes what is not the copy", () => {
  test("a directory without package.json is left in place while the entry is dropped", async () => {
    expect(await h.eject()).toBe(0);
    const notes = "docs/notes";
    writeText(join(h.cwd, notes, "README.md"), "mine\n");
    const { manifest, entry } = await recordedEntry();
    manifest.ejected = { [PKG]: { ...entry, dir: notes } };
    await writeManifest(h.cwd, manifest);
    expect(await h.reattach({ to: BASE_VERSION })).toBe(0);
    expect(readFileSync(join(h.cwd, notes, "README.md"), "utf8")).toBe(
      "mine\n",
    );
    expect((await readManifest(h.cwd))?.ejected).toBeUndefined();
    expect(h.readJson("package.json").overrides).toBeUndefined();
  });

  test("a recorded directory outside the project or a helper transport is refused before any read", async () => {
    expect(await h.eject()).toBe(0);
    const { manifest, entry } = await recordedEntry();
    manifest.ejected = { [PKG]: { ...entry, repo: "ext::sh -c id" } };
    await writeManifest(h.cwd, manifest);
    expect(await h.upstream({ delivery: "patch-file" })).toBe(1);
    expect(await h.reattach({ to: BASE_VERSION })).toBe(1);
    expect(h.output()).toContain(
      "ejected.@anbase/errors.repo takes an https://",
    );
    expect(h.recorded.commands.some((c) => c.includes("ext::sh -c id"))).toBe(
      false,
    );
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(true);
  });
});

describe("a recorded directory reached through a symlink out of the project", () => {
  test("is refused before upstream or reattach reads it", async () => {
    expect(await h.eject()).toBe(0);
    const outside = join(h.root, "outside");
    writeText(join(outside, "package.json"), `{"name":"${PKG}"}\n`);
    symlinkSync(outside, join(h.cwd, "packages/linked"));
    const { manifest, entry } = await recordedEntry();
    manifest.ejected = { [PKG]: { ...entry, dir: "packages/linked" } };
    await writeManifest(h.cwd, manifest);
    expect(await h.upstream({ delivery: "patch-file" })).toBe(1);
    expect(await h.reattach({ to: BASE_VERSION, force: true })).toBe(1);
    expect(h.output()).toContain("not a path inside the project");
    expect(existsSync(join(outside, "package.json"))).toBe(true);
  });
});

describe("reattach options", () => {
  test("--range tilde depends on ~<version>", async () => {
    expect(await h.eject()).toBe(0);
    h.editCopy();
    await releaseWithChange("0.4.1");
    expect(await h.reattach({ to: "0.4.1", range: "tilde" })).toBe(0);
    expect(h.readJson("apps/backend/package.json").dependencies).toEqual({
      [PKG]: "~0.4.1",
    });
  });

  test("--to latest asks the registry", async () => {
    expect(await h.eject()).toBe(0);
    h.recorded = recordingRunner({ latest: BASE_VERSION });
    expect(await h.reattach({ to: "latest" })).toBe(0);
    expect(h.recorded.commands).toContainEqual(["bun", "info", PKG, "version"]);
  });
});

describe("upstream options", () => {
  test("--patch-file names the patch; a name with a directory is refused", async () => {
    expect(await h.eject()).toBe(0);
    h.editCopy();
    expect(
      await h.upstream({
        delivery: "patch-file",
        patchFile: "{{name}}-fix.patch",
      }),
    ).toBe(0);
    expect(existsSync(join(h.cwd, ".anbase/patches/errors-fix.patch"))).toBe(
      true,
    );
    expect(
      await h.upstream({ delivery: "patch-file", patchFile: "../x.patch" }),
    ).toBe(1);
  });

  test("a branch git refuses is refused before anything is pushed", async () => {
    expect(await h.eject()).toBe(0);
    h.editCopy();
    expect(await h.upstream({ branch: "a..b" })).toBe(1);
    expect(await h.upstream({ baseBranch: "-x" })).toBe(1);
    expect(h.recorded.commands.some((c) => c[1] === "push")).toBe(false);
  });

  test("the issue fence outgrows any backtick run in the patch", () => {
    const patch = "+```ts\n+const x = 1;\n+```\n";
    const body = issueBody("Body", patch);
    expect(body).toBe(`Body\n\n\`\`\`\`diff\n${patch}\`\`\`\`\n`);
  });

  test("the GitHub host follows the recorded repository", () => {
    expect(gitHostOf("https://ghe.acme.dev/acme/anbase.git")).toBe(
      "ghe.acme.dev",
    );
    expect(gitHostOf("git@ghe.acme.dev:acme/anbase.git")).toBe("ghe.acme.dev");
    expect(gitHostOf("ssh://git@ghe.acme.dev/acme/anbase")).toBe(
      "ghe.acme.dev",
    );
    expect(gitHostOf("/home/me/anbase")).toBeUndefined();
    expect(gitHostOf("file:///home/me/anbase")).toBeUndefined();
  });

  test("the upstream repository and push transport follow the recorded repository", () => {
    expect(githubRepoOf("https://github.com/acme/anbase.git")).toBe(
      "acme/anbase",
    );
    expect(githubRepoOf("git@github.com:acme/anbase.git")).toBe("acme/anbase");
    expect(githubRepoOf("ssh://git@github.com/acme/anbase")).toBe(
      "acme/anbase",
    );
    expect(githubRepoOf("/home/me/anbase")).toBeUndefined();
    expect(pushUrlFor("git@github.com:acme/anbase.git", "me/anbase")).toBe(
      "git@github.com:me/anbase.git",
    );
    expect(pushUrlFor("https://github.com/acme/anbase.git", "me/anbase")).toBe(
      "https://github.com/me/anbase.git",
    );
  });
});

describe("doctor --fail-behind", () => {
  test("fails once the latest release is the given distance ahead, and passes by default", async () => {
    expect(await h.eject()).toBe(0);
    linkInstalledCopy(h.cwd);
    const run = h.recorded.runner;
    expect(await doctorCommand({ cwd: h.cwd, modules: [], run })).toBe(0);
    expect(
      await doctorCommand({
        cwd: h.cwd,
        modules: [],
        run,
        failBehind: "major",
      }),
    ).toBe(0);
    expect(
      await doctorCommand({
        cwd: h.cwd,
        modules: [],
        run,
        failBehind: "minor",
      }),
    ).toBe(1);
    expect(h.output()).toContain(
      "minor release(s) behind, at or past --fail-behind minor",
    );
  });

  test("behindBy names the part that moved", () => {
    expect(behindBy("0.3.2", "0.3.2")).toBe("none");
    expect(behindBy("0.3.2", "0.3.1")).toBe("none");
    expect(behindBy("0.3.2", "0.3.3")).toBe("patch");
    expect(behindBy("0.3.2", "0.4.0")).toBe("minor");
    expect(behindBy("0.3.2", "1.0.0")).toBe("major");
  });
});
