import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  createCtx,
  type Module,
  ModuleRevertError,
  type ModuleWarning,
  revert,
  run,
  SCAFFOLD_WARNING_CODE,
} from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import { AGENT_RULES_MARKERS } from "../src/modules/anbase/agent-rules";
import { AgentFilesUnreachableError } from "../src/modules/anbase/unreachable-error";
import {
  MODULE_WARNING_CODE,
  type ModuleWarningCode,
} from "../src/modules/warnings";

interface LinkDirection {
  readonly link: string;
  readonly real: string;
}

const LINK_DIRECTIONS: LinkDirection[] = [
  { link: "CLAUDE.md", real: "AGENTS.md" },
  { link: "AGENTS.md", real: "CLAUDE.md" },
];

const OWN_TEXT = "# Own rules\n";

let dir: string;
let warnings: ModuleWarning[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-agent-links-"));
  writeFileSync(join(dir, "package.json"), '{ "name": "demo" }');
  warnings = [];
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** anbase requires base; these tests need none of what base writes. */
const stubBase: Module = {
  id: "base",
  name: "base",
  description: "",
  category: "base",
  version: "0.1.0",
  async apply() {},
};

async function newCtx(): Promise<Ctx> {
  return createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    exec: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
    onWarning: (warning) => warnings.push(warning),
  });
}

async function applyAnbase(
  ctx: Ctx,
  answers: Record<string, unknown> = {},
): Promise<void> {
  await run(ctx, [stubBase, anbaseModule], { answers: { anbase: answers } });
}

function readText(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

function isLink(path: string): boolean {
  return lstatSync(join(dir, path)).isSymbolicLink();
}

function linked(code: string): boolean {
  return warnings.some((warning) => warning.code === code);
}

/** Applies anbase, then makes `link` a link to `real`, which keeps `real`'s content prefixed with the project's own text. */
async function linkedProject(link: string, real: string): Promise<Ctx> {
  const ctx = await newCtx();
  await applyAnbase(ctx);
  const block = readText("AGENTS.md");
  rmSync(join(dir, "AGENTS.md"));
  rmSync(join(dir, "CLAUDE.md"));
  writeFileSync(join(dir, real), `${OWN_TEXT}\n${block}`);
  symlinkSync(real, join(dir, link));
  warnings = [];
  return ctx;
}

describe("CLAUDE.md and AGENTS.md as one file", () => {
  test("AGENTS.md -> CLAUDE.md: the import is taken out and the block written into CLAUDE.md, the real file", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(readText("CLAUDE.md")).toBe("@AGENTS.md\n");
    rmSync(join(dir, "AGENTS.md"));
    symlinkSync("CLAUDE.md", join(dir, "AGENTS.md"));
    warnings = [];

    await applyAnbase(ctx);
    const shared = readText("CLAUDE.md");
    expect(shared.startsWith(AGENT_RULES_MARKERS.begin)).toBe(true);
    expect(shared).not.toContain("@AGENTS.md");
    expect(isLink("AGENTS.md")).toBe(true);
    expect(isLink("CLAUDE.md")).toBe(false);
    expect(linked(MODULE_WARNING_CODE.AGENTS_MD_LINKED)).toBe(true);

    await applyAnbase(ctx);
    expect(readText("CLAUDE.md")).toBe(shared);
  });

  test.each(LINK_DIRECTIONS)(
    "agents-md, $link -> $real: the project's own text stays and the block is written once",
    async ({ link, real }) => {
      const ctx = await linkedProject(link, real);
      writeFileSync(join(dir, real), `@AGENTS.md\n\n${readText(real)}`);
      await applyAnbase(ctx);
      const shared = readText(real);
      expect(
        shared.startsWith(`${OWN_TEXT}\n${AGENT_RULES_MARKERS.begin}`),
      ).toBe(true);
      expect(shared.split(AGENT_RULES_MARKERS.begin)).toHaveLength(2);
      expect(isLink(link)).toBe(true);
    },
  );

  test.each(LINK_DIRECTIONS)(
    "none, $link -> $real: the block leaves the real file, the link stays",
    async ({ link, real }) => {
      const ctx = await linkedProject(link, real);
      await applyAnbase(ctx, { agentInstructions: "none" });
      expect(readText(real)).toBe(OWN_TEXT);
      expect(isLink(link)).toBe(true);
    },
  );

  test.each(LINK_DIRECTIONS)(
    "none, $link -> $real: a real file holding only the block is deleted, and a second run neither warns nor writes",
    async ({ link, real }) => {
      const ctx = await linkedProject(link, real);
      writeFileSync(join(dir, real), readText(real).replace(OWN_TEXT, ""));
      await applyAnbase(ctx, { agentInstructions: "none" });
      expect(existsSync(join(dir, real))).toBe(false);
      expect(isLink(link)).toBe(true);

      warnings = [];
      await applyAnbase(ctx, { agentInstructions: "none" });
      expect(existsSync(join(dir, real))).toBe(false);
      expect(isLink(link)).toBe(true);
      expect(linked(MODULE_WARNING_CODE.AGENTS_MD_LINKED)).toBe(false);
    },
  );

  test.each(LINK_DIRECTIONS)(
    "revert, $link -> $real: the block leaves the real file, the link stays",
    async ({ link, real }) => {
      const ctx = await linkedProject(link, real);
      await revert(ctx, anbaseModule);
      expect(readText(real)).toBe(OWN_TEXT);
      expect(isLink(link)).toBe(true);
    },
  );

  test("a two-hop chain to an AGENTS.md that does not exist yet writes AGENTS.md once, with no import", async () => {
    symlinkSync("AGENTS.md", join(dir, "link2.md"));
    symlinkSync("link2.md", join(dir, "CLAUDE.md"));
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const agents = readText("AGENTS.md");
    expect(agents.startsWith(AGENT_RULES_MARKERS.begin)).toBe(true);
    expect(agents).not.toContain("@AGENTS.md");
    expect(isLink("CLAUDE.md")).toBe(true);
    expect(isLink("link2.md")).toBe(true);
    expect(isLink("AGENTS.md")).toBe(false);
    expect(linked(MODULE_WARNING_CODE.AGENTS_MD_LINKED)).toBe(true);
  });

  test("a link loop is left alone with an AGENTS_MD_LINK_LOOP warning", async () => {
    symlinkSync("CLAUDE.md", join(dir, "AGENTS.md"));
    symlinkSync("AGENTS.md", join(dir, "CLAUDE.md"));
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(isLink("AGENTS.md")).toBe(true);
    expect(isLink("CLAUDE.md")).toBe(true);
    expect(warnings).toContainEqual(
      expect.objectContaining({
        code: MODULE_WARNING_CODE.AGENTS_MD_LINK_LOOP,
      }),
    );
  });

  test("an AGENTS.md linked to another file in the project is written and deleted through its real path", async () => {
    mkdirSync(join(dir, "docs"));
    symlinkSync("docs/agents.md", join(dir, "AGENTS.md"));
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(
      readText("docs/agents.md").startsWith(AGENT_RULES_MARKERS.begin),
    ).toBe(true);
    expect(readText("CLAUDE.md")).toBe("@AGENTS.md\n");

    await applyAnbase(ctx, { agentInstructions: "none" });
    expect(existsSync(join(dir, "docs/agents.md"))).toBe(false);
    expect(isLink("AGENTS.md")).toBe(true);
    expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false);
  });

  test("an AGENTS.md linked outside the project is left alone in none mode too", async () => {
    const outside = mkdtempSync(join(tmpdir(), "anbase-agent-links-out-"));
    try {
      const ctx = await newCtx();
      await applyAnbase(ctx);
      writeFileSync(join(outside, "AGENTS.md"), readText("AGENTS.md"));
      rmSync(join(dir, "AGENTS.md"));
      symlinkSync(join(outside, "AGENTS.md"), join(dir, "AGENTS.md"));
      const before = readFileSync(join(outside, "AGENTS.md"), "utf8");

      await applyAnbase(ctx, { agentInstructions: "none" });
      expect(readFileSync(join(outside, "AGENTS.md"), "utf8")).toBe(before);
      expect(isLink("AGENTS.md")).toBe(true);
      expect(readText("CLAUDE.md")).toBe("@AGENTS.md\n");
      expect(warnings).toContainEqual(
        expect.objectContaining({
          code: MODULE_WARNING_CODE.AGENTS_MD_LINK_OUTSIDE,
        }),
      );
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

const INSTRUCTION_MODES = [{ mode: "agents-md" }, { mode: "claude-md" }];

/** Applies anbase in `mode` over CLAUDE.md -> `target`, expecting nothing written and exactly one warning, coded `code`. */
async function expectChainRefused(
  mode: string,
  code: ModuleWarningCode,
  target = "a/b/AGENTS.md",
): Promise<void> {
  symlinkSync(target, join(dir, "CLAUDE.md"));
  const ctx = await newCtx();
  await applyAnbase(ctx, { agentInstructions: mode });
  expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
  expect(isLink("CLAUDE.md")).toBe(true);
  expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false);
  expect(warnings.map((warning) => warning.code)).toEqual([code]);
  expect(
    warnings.some((w) => w.code === SCAFFOLD_WARNING_CODE.REFRESH_FAILED),
  ).toBe(false);
}

describe("a link through a directory that is a link", () => {
  test.each(INSTRUCTION_MODES)(
    "$mode: a directory link leading outside, with the rest of the path missing, is refused and writes nothing",
    async ({ mode }) => {
      const outside = mkdtempSync(join(tmpdir(), "anbase-agent-links-out-"));
      try {
        symlinkSync(outside, join(dir, "a"));
        await expectChainRefused(
          mode,
          MODULE_WARNING_CODE.AGENTS_MD_LINK_OUTSIDE,
        );
        expect(readdirSync(outside)).toEqual([]);
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    },
  );

  test.each(INSTRUCTION_MODES)(
    "$mode: a dangling directory link inside the project is refused and creates no directory",
    async ({ mode }) => {
      symlinkSync("nope", join(dir, "a"));
      await expectChainRefused(
        mode,
        MODULE_WARNING_CODE.AGENTS_MD_LINK_NO_DIRECTORY,
      );
      expect(existsSync(join(dir, "nope"))).toBe(false);
    },
  );

  test.each(INSTRUCTION_MODES)(
    "$mode: a link through a regular file, or up out of a missing directory, is refused",
    async ({ mode }) => {
      writeFileSync(join(dir, "notes"), OWN_TEXT);
      await expectChainRefused(
        mode,
        MODULE_WARNING_CODE.AGENTS_MD_LINK_NO_DIRECTORY,
        "notes/AGENTS.md",
      );
      expect(readText("notes")).toBe(OWN_TEXT);
      rmSync(join(dir, "CLAUDE.md"));
      warnings = [];
      await expectChainRefused(
        mode,
        MODULE_WARNING_CODE.AGENTS_MD_LINK_NO_DIRECTORY,
        "missing/../AGENTS.md",
      );
    },
  );

  test("a directory link inside the project is followed to the real file", async () => {
    mkdirSync(join(dir, "docs"));
    symlinkSync("docs", join(dir, "a"));
    symlinkSync("a/AGENTS.md", join(dir, "AGENTS.md"));
    const ctx = await newCtx();
    await applyAnbase(ctx);
    expect(
      readText("docs/AGENTS.md").startsWith(AGENT_RULES_MARKERS.begin),
    ).toBe(true);
    expect(isLink("AGENTS.md")).toBe(true);
  });
});

describe("one file under two names without a symlink", () => {
  test("a hard link between AGENTS.md and CLAUDE.md gets the block once and loses the self-import", async () => {
    writeFileSync(join(dir, "AGENTS.md"), `@AGENTS.md\n\n${OWN_TEXT}`);
    linkSync(join(dir, "AGENTS.md"), join(dir, "CLAUDE.md"));
    const ctx = await newCtx();
    await applyAnbase(ctx);
    const shared = readText("AGENTS.md");
    expect(shared).toContain(AGENT_RULES_MARKERS.begin);
    expect(shared).toContain(OWN_TEXT);
    expect(shared).not.toContain("@AGENTS.md");
    expect(statSync(join(dir, "CLAUDE.md")).ino).toBe(
      statSync(join(dir, "AGENTS.md")).ino,
    );
    expect(linked(MODULE_WARNING_CODE.AGENTS_MD_LINKED)).toBe(true);

    await applyAnbase(ctx);
    expect(readText("AGENTS.md")).toBe(shared);
  });

  test.skipIf(!caseInsensitiveTmp())(
    "a dangling CLAUDE.md -> agents.md is the same file as AGENTS.md on a case-insensitive file system",
    async () => {
      symlinkSync("agents.md", join(dir, "CLAUDE.md"));
      const ctx = await newCtx();
      await applyAnbase(ctx);
      const shared = readText("AGENTS.md");
      expect(shared.startsWith(AGENT_RULES_MARKERS.begin)).toBe(true);
      expect(shared).not.toContain("@AGENTS.md");
      expect(linked(MODULE_WARNING_CODE.AGENTS_MD_LINKED)).toBe(true);
    },
  );
});

function caseInsensitiveTmp(): boolean {
  const probe = mkdtempSync(join(tmpdir(), "anbase-case-"));
  try {
    writeFileSync(join(probe, "a"), "");
    return existsSync(join(probe, "A"));
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

describe("removing anbase while CLAUDE.md is an unreachable link", () => {
  function recordedModules(): string[] {
    const manifest = JSON.parse(readText(".anbase/manifest.json"));
    return Object.keys(manifest.modules);
  }

  test("fails with the link's code, leaves the module applied, and succeeds once the link is fixed", async () => {
    const ctx = await newCtx();
    await applyAnbase(ctx, { registry: "verdaccio" });
    const block = readText("AGENTS.md");
    const bunfig = readText("bunfig.toml");
    rmSync(join(dir, "CLAUDE.md"));
    symlinkSync("gone/CLAUDE.md", join(dir, "CLAUDE.md"));

    const failure = await revert(ctx, anbaseModule).catch((err) => err);
    expect(failure).toBeInstanceOf(ModuleRevertError);
    expect(failure.cause).toBeInstanceOf(AgentFilesUnreachableError);
    expect(failure.cause.code).toBe(
      MODULE_WARNING_CODE.AGENTS_MD_LINK_NO_DIRECTORY,
    );
    expect(recordedModules()).toContain("anbase");
    expect(readText("AGENTS.md")).toBe(block);
    expect(readText("bunfig.toml")).toBe(bunfig);
    expect(isLink("CLAUDE.md")).toBe(true);

    rmSync(join(dir, "CLAUDE.md"));
    writeFileSync(join(dir, "CLAUDE.md"), "@AGENTS.md\n");
    await revert(ctx, anbaseModule);
    expect(recordedModules()).not.toContain("anbase");
    expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
    expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false);
  });
});
