import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOOLEAN_FLAGS, scanArgv } from "../src/argv";
import {
  acceptedFlags,
  COMMAND_FLAGS,
  FLAG_KIND,
  type FlagCommand,
  GLOBAL_FLAG_TABLE,
} from "../src/commands/accepted-flags";
import { VALUE_FLAGS } from "../src/commands/flags";
import { CliError } from "../src/contract/cli-error";
import { CLI_COMMANDS, type CliCommand } from "../src/contract/commands";
import { GLOBAL_FLAGS } from "../src/contract/output-mode";
import { checkCommandFlags, readCommandFlags } from "../src/flags/parse";
import { COMMAND_USAGE } from "../src/flags/usage";

const CLI = join(import.meta.dir, "../src/index.ts");
const FLAG_COMMANDS: readonly FlagCommand[] = [...CLI_COMMANDS, "help"];
const SWITCHES: readonly string[] = BOOLEAN_FLAGS;
const VALUES: readonly string[] = VALUE_FLAGS;
const USAGE = "usage";

function specsOf(command: FlagCommand) {
  return Object.entries(COMMAND_FLAGS[command]);
}

function refusal(args: readonly string[], command: FlagCommand): CliError {
  try {
    checkCommandFlags(scanArgv(args), command, USAGE);
  } catch (err) {
    if (err instanceof CliError) return err;
    throw err;
  }
  throw new Error(`${args.join(" ")} was accepted`);
}

describe("every command has one flag table", () => {
  test.each([...CLI_COMMANDS])(
    "%s: its usage line names exactly the flags in its table",
    (command: CliCommand) => {
      const named = [...COMMAND_USAGE[command].matchAll(/--([a-z-]+)/g)].map(
        (match) => match[1],
      );
      expect(named.sort()).toEqual(acceptedFlags(command).sort());
    },
  );

  test.each([...FLAG_COMMANDS])(
    "%s: a switch is a known switch and a value flag a known value flag",
    (command) => {
      for (const [flag, spec] of specsOf(command)) {
        const known = spec.type === FLAG_KIND.boolean ? SWITCHES : VALUES;
        expect(known).toContain(flag);
      }
    },
  );

  test("the output-mode global flags are global in the parser", () => {
    for (const flag of GLOBAL_FLAGS) {
      expect(Object.keys(GLOBAL_FLAG_TABLE)).toContain(flag);
    }
  });

  test.each([...FLAG_COMMANDS])(
    "%s accepts every flag in its table and reads each one back",
    (command) => {
      const args = [
        command,
        ...specsOf(command).map(([flag, spec]) =>
          spec.type === FLAG_KIND.boolean ? `--${flag}` : `--${flag}=v`,
        ),
      ];
      const line = scanArgv(args);
      checkCommandFlags(line, command, USAGE);
      const { values, positional } = readCommandFlags(
        line,
        command,
        COMMAND_FLAGS[command],
      );
      const expected = Object.fromEntries(
        specsOf(command).map(([flag, spec]) => {
          if (spec.type === FLAG_KIND.boolean) return [flag, true];
          return [flag, "multiple" in spec ? ["v"] : "v"];
        }),
      );
      expect<unknown>(values).toEqual(expected);
      expect(positional).toEqual([]);
    },
  );

  test.each([...FLAG_COMMANDS])(
    "%s refuses an unknown flag with UNKNOWN_FLAG",
    (command) => {
      const error = refusal([command, "--bogus-flag"], command);
      expect(error.code).toBe("UNKNOWN_FLAG");
      expect(error.exit).toBe(2);
      expect(error.param).toBe("--bogus-flag");
      expect(error.message).toStartWith(
        `${command} does not accept --bogus-flag. Accepted flags: `,
      );
    },
  );

  test.each([...FLAG_COMMANDS])("%s accepts the global flags", (command) => {
    const line = scanArgv([
      command,
      "--json",
      "--no-input",
      "--color",
      "--no-color",
      "-h",
      "-v",
    ]);
    expect(() => checkCommandFlags(line, command, USAGE)).not.toThrow();
  });
});

describe("refusals name the flag as typed", () => {
  test("a misspelled flag gets the closest accepted one as its suggestion", () => {
    const error = refusal(["add", "db", "--dryrun"], "add");
    expect(error.suggestion).toBe("--dry-run");
    expect(error.message).toBe(
      "add does not accept --dryrun. Accepted flags: --answer, --yes, --force, --dry-run, --no-bump, --pin, --unpin, --dependency, --detail, --cwd. Run anbase add --help for usage.",
    );
    expect(error.next).toEqual([
      { command: "anbase add --help", when: "for usage" },
    ]);
  });

  test("a flag nothing resembles gets no suggestion", () => {
    expect(refusal(["remove", "db", "--delivery=x"], "remove").suggestion).toBe(
      undefined,
    );
  });

  test("a long flag typed with one dash is quoted as typed, not split", () => {
    const error = refusal(["eject", "@anbase/logger", "-cwd", "../x"], "eject");
    expect(error.param).toBe("-cwd");
    expect(error.suggestion).toBe("--cwd");
    expect(error.message).toStartWith("eject does not accept -cwd. ");
  });

  test("a one-dash cluster of known shorts is refused whole", () => {
    expect(refusal(["add", "-yh"], "add").param).toBe("-yh");
  });

  test("a short is accepted only where its long flag is", () => {
    expect(() =>
      checkCommandFlags(scanArgv(["add", "-y"]), "add", USAGE),
    ).not.toThrow();
    expect(refusal(["upgrade", "-y"], "upgrade").param).toBe("-y");
  });

  test("another command's flag is unknown, and the value of an unknown flag is not echoed", () => {
    const error = refusal(
      ["upgrade", "--delivery=secret", "--froce"],
      "upgrade",
    );
    expect(error.message).toStartWith(
      "upgrade does not accept --delivery, --froce. ",
    );
    expect(error.message).not.toContain("secret");
  });

  test("a switch given a value is refused; --switch=true is accepted", () => {
    const error = refusal(
      ["eject", "@anbase/logger", "--dry-run=yes"],
      "eject",
    );
    expect(error.code).toBe("INVALID_FLAG_VALUE");
    expect(error.exit).toBe(2);
    expect(error.message).toBe(
      "eject switches take no value: --dry-run=yes. Run anbase eject --help for usage.",
    );
    const line = scanArgv(["eject", "@anbase/logger", "--dry-run=true"]);
    checkCommandFlags(line, "eject", USAGE);
    expect(
      readCommandFlags(line, "eject", COMMAND_FLAGS.eject).values["dry-run"],
    ).toBe(true);
  });

  test("a missing value is reported before an unknown flag", () => {
    expect(refusal(["add", "--bogus", "--cwd"], "add").code).toBe(
      "MISSING_FLAG_VALUE",
    );
  });

  test("no command word is init, and init's flags apply", () => {
    expect(refusal(["--apply"], "init").message).toStartWith(
      "init does not accept --apply.",
    );
  });

  test("a prototype key is an unknown flag", () => {
    expect(refusal(["list", "--constructor"], "list").code).toBe(
      "UNKNOWN_FLAG",
    );
  });
});

describe("readCommandFlags", () => {
  test("switches never take the next word, so module ids sit anywhere", () => {
    const line = scanArgv(["upgrade", "--no-wiring", "db", "--apply", "auth"]);
    const { values, positional } = readCommandFlags(
      line,
      "upgrade",
      COMMAND_FLAGS.upgrade,
    );
    expect(positional).toEqual(["db", "auth"]);
    expect(values["no-wiring"]).toBe(true);
    expect(values.apply).toBe(true);
  });

  test("a repeated flag keeps every value in order", () => {
    const line = scanArgv(["init", "--answer", "a.b=c", "--answer=d.e=f"]);
    expect(
      readCommandFlags(line, "init", COMMAND_FLAGS.init).values.answer,
    ).toEqual(["a.b=c", "d.e=f"]);
  });

  test("with no command word, every positional is the command's", () => {
    const line = scanArgv(["--preset", "api"]);
    const read = readCommandFlags(line, "init", COMMAND_FLAGS.init);
    expect(read.values.preset).toBe("api");
    expect(read.positional).toEqual([]);
  });

  test("a refusal node's parser makes that the checks missed is a usage error", () => {
    let caught: unknown;
    try {
      readCommandFlags(scanArgv(["add", "--bogus"]), "add", COMMAND_FLAGS.add);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(CliError);
    expect(caught).toMatchObject({ code: "INVALID_FLAG_VALUE", exit: 2 });
  });
});

describe("the CLI refuses an unknown flag on every command before it runs", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-strict-"));
    writeFileSync(join(dir, "package.json"), "{}\n");
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  async function cli(args: readonly string[]) {
    const proc = Bun.spawn(["bun", CLI, ...args], {
      cwd: dir,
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

  const cases = FLAG_COMMANDS.map((command) => ({ command }));

  test.each(cases)(
    "$command --bogus-flag exits 2 in human mode and writes nothing",
    async ({ command }) => {
      const before = readdirSync(dir);
      const run = await cli([command, "--bogus-flag", "--cwd", dir]);
      expect(run.exit).toBe(2);
      expect(run.stdout).toBe("");
      expect(run.stderr).toContain(`${command} does not accept --bogus-flag`);
      expect(readdirSync(dir)).toEqual(before);
    },
  );

  test.each(cases)(
    "$command --bogus-flag --json exits 2 with UNKNOWN_FLAG",
    async ({ command }) => {
      const run = await cli([command, "--bogus-flag", "--json"]);
      expect(run.exit).toBe(2);
      expect(JSON.parse(run.stdout)).toMatchObject({
        v: 1,
        ok: false,
        error: { code: "UNKNOWN_FLAG", param: "--bogus-flag" },
      });
    },
  );

  test("eject's refusal lists its accepted flags", async () => {
    const run = await cli(["eject", "@anbase/logger", "-dir", "x"]);
    expect(run.exit).toBe(2);
    expect(run.stderr).toContain("does not accept -dir");
    expect(run.stderr).toContain("Accepted flags: --source");
  });
});
