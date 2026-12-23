import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  type Module,
  type ModuleChange,
  SCAFFOLD_WARNING_CODES,
} from "@anbase/scaffold";
import type { AnswerableModule } from "../src/answers";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules } from "../src/discovery";
import {
  MODULE_WARNING_CODES,
  moduleWarningHint,
  moduleWarningHints,
} from "../src/modules/warnings";
import { unknownNames } from "./support/named-commands";

const CLI = join(import.meta.dir, "../src/index.ts");
const MODULES_DIR = join(import.meta.dir, "../src/modules");
const CLI_SKILL = join(
  import.meta.dir,
  "../../../plugins/anbase-kit/skills/anbase-cli/SKILL.md",
);
const MANIFEST = ".anbase/manifest.json";

const WARNING = {
  code: "EXTRA_STEP",
  message: "extra: mount extraRoutes in routes/index.ts by hand.",
  hint: "Add .use(extraRoutes) to the routes barrel.",
};
const OLD_MODE = {
  code: "EXTRA_OLD_MODE",
  message: "extra: mode old is going away.",
};

/**
 * A registered module that warns on every apply, once more while its `mode`
 * answer is `old`, and in its upgrade check. `code` replaces the apply's
 * code, to register one that breaks the code rule.
 */
function config(code = WARNING.code): string {
  return `const warning = ${JSON.stringify({ ...WARNING, code })};
export default {
  modules: [
    {
      id: "extra",
      name: "extra",
      description: "x",
      category: "devops",
      version: "0.0.1",
      answerSpecs: {
        mode: { kind: "choice", values: ["old", "new"], default: "old", description: "x" },
      },
      apply: async (ctx, answers) => {
        ctx.warn(warning);
        if (answers.mode === "old") ctx.warn(${JSON.stringify(OLD_MODE)});
        await ctx.write("extra.txt", "hi\\n");
      },
      revert: async (ctx) => {
        ctx.warn({ code: "EXTRA_DATA_KEPT", message: "extra: its rows stay." });
        await ctx.deleteFile("extra.txt");
      },
      upgrade: {
        plan: async (project) => {
          project.warn({ ...warning, code: "EXTRA_CHECK" });
          return [];
        },
        apply: async () => {},
      },
    },
  ],
};
`;
}

interface Run {
  stdout: string;
  stderr: string;
  exit: number;
}

let root: string;
let template: string;
let dir: string;

async function cli(args: readonly string[], cwd: string): Promise<Run> {
  const { CI: _ci, ...env } = process.env;
  const proc = Bun.spawn(["bun", CLI, ...args], {
    cwd,
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exit };
}

function envelope(run: Run): Record<string, unknown> {
  const lines = run.stdout.split("\n").filter((line) => line !== "");
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
}

function data(run: Run): Record<string, unknown> {
  return envelope(run).data as Record<string, unknown>;
}

function errorCode(run: Run): unknown {
  return (envelope(run).error as Record<string, unknown>).code;
}

function makeManaged(): void {
  const path = join(dir, MANIFEST);
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const managed = { ...manifest, ownership: "managed", files: {} };
  writeFileSync(path, `${JSON.stringify(managed, null, 2)}\n`);
}

async function addExtra(): Promise<void> {
  expect((await cli(["add", "extra", "--yes"], dir)).exit).toBe(0);
}

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "anbase-warnings-")));
  const init = await cli(["init", "app", "--preset", "empty", "--yes"], root);
  if (init.exit !== 0) throw new Error(`init failed: ${init.stderr}`);
  template = join(root, "app");
  writeFileSync(join(template, "anbase.config.ts"), config());
}, 120_000);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let copies = 0;
beforeEach(() => {
  copies += 1;
  dir = join(root, `copy-${copies}`);
  const modules = join(template, "node_modules");
  cpSync(template, dir, {
    recursive: true,
    filter: (source) => source !== modules,
  });
  symlinkSync(modules, join(dir, "node_modules"));
}, 30_000);

describe("module warnings in the add and upgrade results", () => {
  test("add --dry-run --json lists the warnings the run would record, and writes nothing", async () => {
    const run = await cli(["add", "extra", "--dry-run", "--json"], dir);
    expect(run.exit).toBe(0);
    expect(data(run).warnings).toEqual([WARNING, OLD_MODE]);
    expect(existsSync(join(dir, "extra.txt"))).toBe(false);
  });

  test("an applied add --json lists them, and prints them on stderr only", async () => {
    const run = await cli(["add", "extra", "--yes", "--json"], dir);
    expect(run.exit).toBe(0);
    expect(data(run)).toMatchObject({
      applied: true,
      warnings: [WARNING, OLD_MODE],
    });
    expect(run.stderr).toContain(WARNING.message);
  });

  test("human add still prints the warning on stderr", async () => {
    const run = await cli(["add", "extra", "--yes"], dir);
    expect(run.exit).toBe(0);
    expect(run.stderr).toContain(WARNING.message);
    expect(run.stdout).not.toContain(WARNING.message);
  });

  test("an add with nothing to warn about has no warnings key", async () => {
    const run = await cli(["add", "turborepo", "--dry-run", "--json"], dir);
    expect(run.exit).toBe(0);
    expect(data(run).warnings).toBeUndefined();
  });

  test("upgrade --json lists the upgrade check's and the render's warnings", async () => {
    await addExtra();
    makeManaged();
    const run = await cli(["upgrade", "--json"], dir);
    expect(data(run).warnings).toEqual([
      { ...WARNING, code: "EXTRA_CHECK" },
      WARNING,
      OLD_MODE,
    ]);
  });

  test("human upgrade prints the same warnings once", async () => {
    await addExtra();
    makeManaged();
    const run = await cli(["upgrade"], dir);
    expect(run.stderr.split(WARNING.message)).toHaveLength(3);
    expect(run.stderr.split(OLD_MODE.message)).toHaveLength(2);
  });

  test("the recorded-answers render is the ancestor, so its warnings are left out", async () => {
    await addExtra();
    makeManaged();
    const run = await cli(
      ["upgrade", "--answer", "extra.mode=new", "--json"],
      dir,
    );
    const codes = (data(run).warnings as { code: string }[]).map(
      (warning) => warning.code,
    );
    expect(codes).toEqual(["EXTRA_CHECK", WARNING.code]);
  });

  test("an upgrade limited to other modules lists none of a module it leaves alone", async () => {
    await addExtra();
    makeManaged();
    const run = await cli(["upgrade", "base", "--json"], dir);
    expect(data(run).warnings).toBeUndefined();
  });

  test("create-once upgrade --apply that fails partway still returns its data", async () => {
    await addExtra();
    chmodSync(join(dir, MANIFEST), 0o444);
    chmodSync(join(dir, ".anbase"), 0o555);
    try {
      const run = await cli(["upgrade", "--apply", "--json"], dir);
      expect(run.exit).toBe(1);
      expect(envelope(run)).toMatchObject({
        ok: false,
        data: { ownership: "create-once" },
        error: { code: "INTERNAL" },
      });
    } finally {
      chmodSync(join(dir, ".anbase"), 0o755);
      chmodSync(join(dir, MANIFEST), 0o644);
    }
  });
});

describe("create-once upgrade --apply that fails partway", () => {
  const changed: AnswerableModule = {
    id: "changed",
    name: "changed",
    description: "x",
    category: "devops",
    version: "0.0.3",
    changes: [
      { kind: "note", version: "0.0.2", summary: "first" },
      { kind: "note", version: "0.0.3", summary: "second" },
    ],
    apply: async () => {},
  };
  const FIRST = {
    code: "CHANGED_FIRST",
    message: "changed: first step taken.",
  };

  test("keeps the warnings the changes recorded before one threw", async () => {
    const path = join(dir, MANIFEST);
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    manifest.modules.changed = {
      version: "0.0.1",
      appliedAt: new Date(0).toISOString(),
      answers: {},
    };
    writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
    const modules: readonly Module[] = [...listBuiltInModules(), changed];
    const outcome = await upgradeCommand(
      {
        moduleIds: [],
        apply: true,
        adopt: [],
        keep: [],
        take: [],
        answers: [],
        assumeDefaults: false,
        bump: false,
        cwd: dir,
        modules,
        applyChange: async (change: ModuleChange, ctx) => {
          if (change.summary === "second") throw new Error("second failed");
          ctx.warn(FIRST);
        },
      },
      { json: true },
    );
    expect(outcome.failure?.message).toBe("second failed");
    expect(outcome.data).toMatchObject({
      ownership: "create-once",
      applied: false,
      warnings: [FIRST],
    });
    expect(JSON.parse(readFileSync(path, "utf8")).modules.changed.version).toBe(
      "0.0.1",
    );
  });
});

describe("remove and init list warnings too", () => {
  test("remove --json, dry run and applied", async () => {
    await addExtra();
    const removed = {
      code: "EXTRA_DATA_KEPT",
      message: "extra: its rows stay.",
    };
    const dry = await cli(["remove", "extra", "--dry-run", "--json"], dir);
    expect(data(dry).warnings).toEqual([removed]);
    const run = await cli(["remove", "extra", "--yes", "--json"], dir);
    expect(run.exit).toBe(0);
    expect(data(run).warnings).toEqual([removed]);
  });

  test("init --dry-run --json lists a built-in module's warning", async () => {
    const run = await cli(
      [
        "init",
        "warned",
        "--preset",
        "full",
        "--dry-run",
        "--json",
        "--answer",
        "auth.passkey=true",
        "--answer",
        "auth.passkeyRequireVerifiedEmail=false",
      ],
      root,
    );
    expect(run.exit).toBe(0);
    const codes = (data(run).warnings as { code: string }[]).map(
      (warning) => warning.code,
    );
    expect(codes).toContain("PASSKEY_UNVERIFIED_EMAIL");
  }, 60_000);
});

describe("a warning code that breaks the rule is the module's defect", () => {
  beforeEach(() => {
    writeFileSync(join(dir, "anbase.config.ts"), config("bad-code"));
  });

  test("add reports MODULE_INVALID", async () => {
    const run = await cli(["add", "extra", "--yes", "--json"], dir);
    expect(run.exit).toBe(1);
    expect(errorCode(run)).toBe("MODULE_INVALID");
  });

  test("add --dry-run reports MODULE_INVALID", async () => {
    const run = await cli(["add", "extra", "--dry-run", "--json"], dir);
    expect(run.exit).toBe(1);
    expect(errorCode(run)).toBe("MODULE_INVALID");
  });

  test("upgrade reports MODULE_INVALID", async () => {
    writeFileSync(join(dir, "anbase.config.ts"), config());
    await addExtra();
    makeManaged();
    writeFileSync(join(dir, "anbase.config.ts"), config("bad-code"));
    const run = await cli(["upgrade", "--json"], dir);
    expect(run.exit).toBe(1);
    expect(errorCode(run)).toBe("MODULE_INVALID");
  });
});

describe("built-in module warnings", () => {
  test.each([...MODULE_WARNING_CODES])(
    "the %s hint names only commands, flags and answers that exist",
    (code) => {
      expect(unknownNames(moduleWarningHint(code))).toEqual([]);
    },
  );

  test("every code has its own hint", () => {
    const hints = Object.values(moduleWarningHints());
    expect(new Set(hints).size).toBe(MODULE_WARNING_CODES.length);
  });

  test("the module and scaffold code sets are disjoint", () => {
    const scaffold: readonly string[] = SCAFFOLD_WARNING_CODES;
    expect(
      MODULE_WARNING_CODES.filter((code) => scaffold.includes(code)),
    ).toEqual([]);
  });

  test("the anbase-cli skill's code table lists every code", () => {
    const skill = readFileSync(CLI_SKILL, "utf8");
    const missing = [...MODULE_WARNING_CODES, ...SCAFFOLD_WARNING_CODES].filter(
      (code) => !skill.includes(`| \`${code}\` |`),
    );
    expect(missing).toEqual([]);
  });

  test("modules warn through ctx.warn with a code, never ctx.log.warn", () => {
    const offenders: string[] = [];
    const walk = (path: string) => {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        const full = join(path, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        const rel = relative(MODULES_DIR, full);
        if (/\.log\.warn\(/.test(readFileSync(full, "utf8"))) {
          offenders.push(rel);
        }
      }
    };
    walk(MODULES_DIR);
    expect(offenders).toEqual([]);
  });
});
