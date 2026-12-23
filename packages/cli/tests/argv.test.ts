import { describe, expect, test } from "bun:test";
import {
  BOOLEAN_FLAGS,
  flagBool,
  normalizeSwitches,
  scanArgv,
} from "../src/argv";

describe("scanArgv", () => {
  test("the first positional is the command word, wherever flags sit", () => {
    expect(scanArgv(["add", "db"]).command).toBe("add");
    expect(scanArgv(["--cwd", "/x", "doctor"]).command).toBe("doctor");
    expect(scanArgv(["--json"]).command).toBeUndefined();
  });

  test("a value flag takes the next token; a switch never does", () => {
    const scanned = scanArgv(["--scope", "@demo", "--no-wiring", "upgrade"]);
    expect(scanned.flags.scope).toBe("@demo");
    expect(scanned.command).toBe("upgrade");
  });

  test("-h, -v and -y read as --help, --version and --yes", () => {
    const { flags } = scanArgv(["-h", "-v", "-y"]);
    expect(flagBool(flags, "help")).toBe(true);
    expect(flagBool(flags, "version")).toBe(true);
    expect(flagBool(flags, "yes")).toBe(true);
  });

  test("a value flag missing its value does not hide the switch after it", () => {
    const { flags } = scanArgv(["upgrade", "--cwd", "--json"]);
    expect(flagBool(flags, "json")).toBe(true);
  });

  test("--json=true reads as --json", () => {
    expect(flagBool(scanArgv(["add", "--json=true"]).flags, "json")).toBe(true);
    expect(flagBool(scanArgv(["add"]).flags, "json")).toBe(false);
  });

  test.each(BOOLEAN_FLAGS.map((flag) => [flag]))(
    "--%s followed by a word leaves the word as the command",
    (flag) => {
      expect(scanArgv([`--${flag}`, "add"]).command).toBe("add");
    },
  );
});

describe("normalizeSwitches", () => {
  test("--<switch>=true becomes --<switch>; any other value stays for the check to refuse", () => {
    expect(
      normalizeSwitches(
        ["add", "--dry-run=true", "--dry-run=yes", "--scope=true"],
        ["dry-run"],
      ),
    ).toEqual(["add", "--dry-run", "--dry-run=yes", "--scope=true"]);
  });

  test("nothing after -- is touched, and positions stay", () => {
    expect(
      normalizeSwitches(["--force=true", "--", "--force=true"], ["force"]),
    ).toEqual(["--force", "--", "--force=true"]);
  });
});
