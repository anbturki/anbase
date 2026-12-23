import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  EXEC_OUTPUT,
  type ExecOptions,
  exec,
  readManifest,
} from "@anbase/scaffold";
import { HUMAN_STYLE } from "../src/contract/cli-error";
import {
  type CommandOutcome,
  reportOutcome,
} from "../src/contract/command-outcome";
import type { EnvelopeData } from "../src/contract/envelope";
import { createJsonReporter } from "../src/contract/reporters/json";
import { EjectError } from "../src/eject/errors";
import { withOutputOnStderr } from "../src/results/command-io";
import {
  BASE_VERSION,
  COPY_DIR,
  LATEST,
  OK,
  PKG,
} from "./support/eject-fixture";
import { useEjectHarness } from "./support/eject-harness";

const h = useEjectHarness();
const EDITED_FILE = `${COPY_DIR}/src/index.ts`;
const EDIT_MARKER = "[app]";
/** gh's token variable; the result must never carry its value. */
const GH_TOKEN_ENV = "GH_TOKEN";

function envelopeLines<T extends EnvelopeData>(
  command: "eject" | "upstream" | "reattach",
  outcome: CommandOutcome<T>,
): { exit: number; lines: string[] } {
  const lines: string[] = [];
  const reporter = createJsonReporter({
    pretty: false,
    stdout: { write: (text) => lines.push(text) },
  });
  return { exit: reportOutcome(reporter, command, outcome), lines };
}

describe("anbase eject --json", () => {
  test("a dry run returns the plan as data, prints nothing and writes nothing", async () => {
    const { data, failure } = await h.ejectJson({ dryRun: true });
    expect(failure).toBeUndefined();
    expect(h.printed).toEqual([]);
    expect(data).toMatchObject({
      package: PKG,
      version: BASE_VERSION,
      source: "local-checkout",
      dir: COPY_DIR,
      exports: "source",
      link: "overrides",
      manager: "bun",
      pinned: true,
      installed: false,
      dryRun: true,
      next: [],
    });
    expect(data.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(data.declarations).toEqual([
      {
        workspace: "apps/backend",
        field: "dependencies",
        spec: `^${BASE_VERSION}`,
      },
    ]);
    expect(data.links).toEqual([
      { path: "package.json", key: `overrides.${PKG}`, spec: "workspace:*" },
      {
        path: "apps/backend/package.json",
        key: `dependencies.${PKG}`,
        spec: "workspace:*",
      },
    ]);
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
  });

  test("an applied run reports the install and the next steps from templates", async () => {
    const { data } = await h.ejectJson({ pin: false });
    expect(h.printed).toEqual([]);
    expect(data).toMatchObject({
      dryRun: false,
      installed: true,
      pinned: false,
    });
    expect(data.next).toEqual([
      {
        command: "anbase doctor",
        cwd: h.cwd,
        when: "to check every dependent resolves the copy",
      },
      {
        command: `anbase upstream ${PKG}`,
        cwd: h.cwd,
        when: "once the copy holds changes to send to anbase",
      },
    ]);
    expect((await readManifest(h.cwd))?.ejected?.[PKG]?.dir).toBe(COPY_DIR);
  });

  test("a refusal throws the typed error for main and prints nothing", async () => {
    await h.ejectJson();
    await expect(h.ejectJson()).rejects.toBeInstanceOf(EjectError);
    expect(h.printed).toEqual([]);
  });

  test("stdout gets exactly one JSON document", async () => {
    const { exit, lines } = envelopeLines("eject", await h.ejectJson());
    expect(exit).toBe(0);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      v: 1,
      ok: true,
      command: "eject",
      data: { package: PKG, installed: true },
    });
    expect(h.printed).toEqual([]);
  });
});

describe("anbase upstream --json", () => {
  test("a dry run reports the patch's files and size, never its text", async () => {
    await h.eject();
    h.editCopy();
    h.printed.length = 0;
    const { data } = await h.upstreamJson({ dryRun: true });
    expect(h.printed).toEqual([]);
    expect(data).toMatchObject({
      package: PKG,
      version: BASE_VERSION,
      delivery: "github-pr",
      target: {
        delivery: "github-pr",
        repo: "anbturki/anbase",
        pushRepo: "anbturki/anbase",
        baseBranch: "main",
      },
      dryRun: true,
      next: [],
    });
    expect(data.commands?.map(({ step }) => step)).toEqual([
      "commit",
      "push",
      "open-pr",
    ]);
    expect(data.patch?.files).toEqual([EDITED_FILE]);
    expect(data.patch?.bytes).toBeGreaterThan(0);
    expect(data.patch?.text).toBeUndefined();
    expect(JSON.stringify(data)).not.toContain(EDIT_MARKER);
    expect(h.recorded.commands.some(([cmd]) => cmd === "gh")).toBe(false);
  });

  test("--detail full adds the patch text", async () => {
    await h.eject();
    h.editCopy();
    const { data } = await h.upstreamJson({ dryRun: true, detail: "full" });
    expect(data.patch?.text).toContain(EDIT_MARKER);
  });

  test("an unknown --detail is refused before anything is read", async () => {
    await h.eject();
    await expect(h.upstreamJson({ detail: "everything" })).rejects.toThrow(
      '--detail takes one of summary, full, not "everything".',
    );
  });

  test("a delivered patch file reports its path and reattach as the next step", async () => {
    await h.eject();
    h.editCopy();
    h.printed.length = 0;
    const { data } = await h.upstreamJson({ delivery: "patch-file" });
    expect(h.printed).toEqual([]);
    const path = ".anbase/patches/errors@0.3.2.patch";
    expect(data.target).toEqual({ delivery: "patch-file", path });
    expect(data.delivered).toBe(path);
    expect(data.next).toEqual([
      {
        command: `anbase reattach ${PKG}`,
        cwd: h.cwd,
        when: "once a release holds the change",
      },
    ]);
  });

  test("an unchanged copy is a noop", async () => {
    await h.eject();
    const { data } = await h.upstreamJson({ delivery: "patch-file" });
    expect(data).toEqual({
      package: PKG,
      version: BASE_VERSION,
      dryRun: false,
      noop: true,
      next: [],
    });
  });

  test("no token from the environment reaches the result", async () => {
    const token = "ghp_fixtureTokenThatMustNotLeak";
    const saved = process.env[GH_TOKEN_ENV];
    process.env[GH_TOKEN_ENV] = token;
    try {
      await h.eject();
      h.editCopy();
      const { lines } = envelopeLines("upstream", await h.upstreamJson());
      expect(lines).toHaveLength(1);
      expect(lines[0]).not.toContain(token);
      expect(lines[0]).toContain("https://github.com/anbturki/anbase/pull/1");
    } finally {
      if (saved === undefined) delete process.env[GH_TOKEN_ENV];
      else process.env[GH_TOKEN_ENV] = saved;
    }
  });
});

describe("anbase reattach --json", () => {
  test("a release lacking local changes is a silent failure with the changed files as data", async () => {
    await h.eject();
    h.editCopy();
    h.printed.length = 0;
    const { data, failure } = await h.reattachJson({ to: LATEST });
    expect(h.printed).toEqual([]);
    expect(failure?.code).toBe("RELEASE_MISSING_CHANGES");
    expect(failure?.exit).toBe(1);
    expect(failure?.human.style).toBe(HUMAN_STYLE.silent);
    expect(failure?.next?.map(({ command }) => command)).toEqual([
      `anbase upstream ${PKG}`,
      `anbase reattach ${PKG} --force`,
    ]);
    expect(failure?.next?.map(({ cwd }) => cwd)).toEqual([h.cwd, h.cwd]);
    expect(data.missingChanges?.forced).toBe(false);
    expect(data.missingChanges?.files).toContain(EDITED_FILE);
    expect(data.missingChanges?.text).toBeUndefined();
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(true);

    const { exit, lines } = envelopeLines("reattach", { data, failure });
    expect(exit).toBe(1);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      ok: false,
      error: { code: "RELEASE_MISSING_CHANGES" },
    });
  });

  test("--detail full adds the missing diff", async () => {
    await h.eject();
    h.editCopy();
    const { data } = await h.reattachJson({ to: LATEST, detail: "full" });
    expect(data.missingChanges?.text).toContain(EDIT_MARKER);
  });

  test("--force succeeds and marks the dropped changes", async () => {
    await h.eject();
    h.editCopy();
    const { data, failure } = await h.reattachJson({ to: LATEST, force: true });
    expect(failure).toBeUndefined();
    expect(data.missingChanges?.forced).toBe(true);
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(false);
  });

  test("a dry run on an unchanged copy returns the plan", async () => {
    await h.eject();
    h.printed.length = 0;
    const { data, failure } = await h.reattachJson({
      to: BASE_VERSION,
      dryRun: true,
      range: "tilde",
    });
    expect(failure).toBeUndefined();
    expect(h.printed).toEqual([]);
    expect(data).toEqual({
      package: PKG,
      to: BASE_VERSION,
      range: `~${BASE_VERSION}`,
      deletes: COPY_DIR,
      dropsLink: `overrides.${PKG}`,
      missingChanges: undefined,
      dryRun: true,
      warnings: [],
      next: [],
    });
    expect(existsSync(join(h.cwd, COPY_DIR))).toBe(true);
  });
});

describe("command output under --json", () => {
  test("a command that would inherit stdout writes it to stderr instead", async () => {
    const calls: ExecOptions[] = [];
    const run = withOutputOnStderr(async (_cmd, _args, opts) => {
      calls.push({ ...opts });
      return OK;
    });
    await run("bun", ["install"], { cwd: h.cwd });
    expect(calls).toEqual([{ cwd: h.cwd, output: EXEC_OUTPUT.stderr }]);
  });

  test("a child's stdout reaches stderr, not stdout", async () => {
    const script = `process.stdout.write("to-stderr\\n")`;
    const proc = Bun.spawn(
      [
        "bun",
        "-e",
        `import { withOutputOnStderr } from ${JSON.stringify(join(import.meta.dir, "../src/results/command-io.ts"))}; import { exec } from "@anbase/scaffold"; await withOutputOnStderr(exec)("bun", ["-e", ${JSON.stringify(script)}]);`,
      ],
      { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    await proc.exited;
    expect(stdout).toBe("");
    expect(stderr).toContain("to-stderr");
  });

  test("a quiet command is passed through unchanged", async () => {
    const run = withOutputOnStderr((cmd, args, opts) => exec(cmd, args, opts));
    const result = await run("git", ["--version"], { silent: true });
    expect(result.stdout).toContain("git version");
  });
});
