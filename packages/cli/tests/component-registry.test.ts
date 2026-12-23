import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { componentRegistryOutcome } from "../src/commands/component-registry";
import { CLI_ERROR_CODE } from "../src/contract/codes";
import { onlyEnvelope, runCli, treeOf } from "./support/json-cli";

const SHIPPED = join(import.meta.dir, "..", "registry");
const JSON_IO = { json: true };
const HOSTED = "https://registry.example/r/{name}.json";

let cwd: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "anbase-component-registry-"));
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

function errorOf(envelope: Record<string, unknown>): Record<string, unknown> {
  const { error } = envelope;
  if (typeof error !== "object" || error === null) {
    throw new Error("no error object");
  }
  return Object.fromEntries(Object.entries(error));
}

describe("componentRegistryOutcome", () => {
  test("with no options writes exactly the files the CLI package ships", async () => {
    const outcome = await componentRegistryOutcome({ cwd }, JSON_IO);
    expect(outcome.failure).toBeUndefined();
    expect(outcome.data.out).toBe("registry");
    const written = readdirSync(join(cwd, "registry")).sort();
    const shipped = readdirSync(SHIPPED).sort();
    expect(written).toEqual(shipped);
    for (const name of shipped) {
      expect(readFileSync(join(cwd, "registry", name), "utf8")).toBe(
        readFileSync(join(SHIPPED, name), "utf8"),
      );
    }
  });

  test("options reach the catalog and the items", async () => {
    await componentRegistryOutcome(
      {
        cwd,
        out: "public/r",
        namespace: "@kit",
        name: "kit",
        homepage: "https://kit.example",
        url: HOSTED,
      },
      JSON_IO,
    );
    const read = (name: string): unknown =>
      JSON.parse(readFileSync(join(cwd, "public/r", name), "utf8"));
    expect(read("registry.json")).toMatchObject({
      name: "kit",
      homepage: "https://kit.example",
    });
    expect(read("combobox.json")).toMatchObject({
      registryDependencies: ["@kit/command"],
    });
  });

  test("a dry run lists the files and writes nothing", async () => {
    const outcome = await componentRegistryOutcome(
      { cwd, dryRun: true },
      JSON_IO,
    );
    expect(outcome.data.dryRun).toBe(true);
    expect(outcome.data.files).toContain("registry.json");
    expect(treeOf(cwd)).toEqual({});
  });

  test("a bad option is refused by its flag and nothing is written", async () => {
    const outcome = await componentRegistryOutcome(
      { cwd, url: "https://x/r/item.json" },
      JSON_IO,
    );
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.INVALID_FLAG_VALUE);
    expect(outcome.failure?.param).toBe("--url");
    expect(treeOf(cwd)).toEqual({});
  });
});

describe("componentRegistryOutcome writes only where it should", () => {
  test("a file with other content is refused without --force", async () => {
    mkdirSync(join(cwd, "registry"));
    writeFileSync(join(cwd, "registry", "drawer.json"), "{}\n");
    const outcome = await componentRegistryOutcome({ cwd }, JSON_IO);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.FILE_CONFLICT);
    expect(outcome.data.existing).toEqual(["drawer.json"]);
    expect(treeOf(cwd)).toEqual({ "registry/drawer.json": "{}\n" });
  });

  test("--force replaces it", async () => {
    mkdirSync(join(cwd, "registry"));
    writeFileSync(join(cwd, "registry", "drawer.json"), "{}\n");
    const outcome = await componentRegistryOutcome(
      { cwd, force: true },
      JSON_IO,
    );
    expect(outcome.failure).toBeUndefined();
    expect(readFileSync(join(cwd, "registry", "drawer.json"), "utf8")).toBe(
      readFileSync(join(SHIPPED, "drawer.json"), "utf8"),
    );
  });

  test("a file it already wrote with the same content is no conflict", async () => {
    await componentRegistryOutcome({ cwd }, JSON_IO);
    const again = await componentRegistryOutcome({ cwd }, JSON_IO);
    expect(again.failure).toBeUndefined();
  });

  test("--out outside the project is refused", async () => {
    const outcome = await componentRegistryOutcome(
      { cwd, out: "../elsewhere" },
      JSON_IO,
    );
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.PATH_OUTSIDE_PROJECT);
    expect(outcome.failure?.param).toBe("--out");
  });

  test("--out through a symlink that leaves the project is refused", async () => {
    const outside = mkdtempSync(join(tmpdir(), "anbase-registry-outside-"));
    try {
      symlinkSync(outside, join(cwd, "link"));
      const outcome = await componentRegistryOutcome(
        { cwd, out: "link/r" },
        JSON_IO,
      );
      expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.PATH_OUTSIDE_PROJECT);
      expect(readdirSync(outside)).toEqual([]);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test("a directory it cannot write is a coded failure", async () => {
    writeFileSync(join(cwd, "registry"), "a file, not a directory\n");
    const outcome = await componentRegistryOutcome({ cwd }, JSON_IO);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.WRITE_FAILED);
  });

  test("a file it cannot read is a coded failure, not a silent overwrite", async () => {
    mkdirSync(join(cwd, "registry"));
    const locked = join(cwd, "registry", "drawer.json");
    writeFileSync(locked, "{}\n");
    chmodSync(locked, 0o000);
    try {
      const outcome = await componentRegistryOutcome(
        { cwd, force: true },
        JSON_IO,
      );
      expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.WRITE_FAILED);
      expect(outcome.failure?.message).toContain("drawer.json");
      expect(existsSync(join(cwd, "registry", "registry.json"))).toBe(false);
    } finally {
      chmodSync(locked, 0o644);
    }
  });

  test("--url returns the components.json entry", async () => {
    const outcome = await componentRegistryOutcome(
      { cwd, url: HOSTED, dryRun: true },
      JSON_IO,
    );
    expect(outcome.data.componentsJson).toEqual({
      registries: { "@anbase": HOSTED },
    });
    const plain = await componentRegistryOutcome(
      { cwd, dryRun: true },
      JSON_IO,
    );
    expect(plain.data.componentsJson).toBeUndefined();
  });
});

describe("anbase component registry", () => {
  test("returns the files in the JSON envelope", async () => {
    const run = await runCli(
      ["component", "registry", "--dry-run", "--json"],
      cwd,
    );
    expect(run.exit).toBe(0);
    const envelope = onlyEnvelope(run);
    expect(envelope.ok).toBe(true);
    expect(JSON.stringify(envelope.data)).toContain('"combobox.json"');
  });

  test("component add refuses a registry flag", async () => {
    const run = await runCli(
      ["component", "add", "sonner", "--namespace", "@kit", "--json"],
      cwd,
    );
    const error = errorOf(onlyEnvelope(run));
    expect(error.code).toBe(CLI_ERROR_CODE.UNKNOWN_FLAG);
    expect(error.param).toBe("--namespace");
  });

  test("component registry refuses an add flag", async () => {
    const run = await runCli(
      ["component", "registry", "--target-dir", "x", "--json"],
      cwd,
    );
    expect(errorOf(onlyEnvelope(run)).code).toBe(CLI_ERROR_CODE.UNKNOWN_FLAG);
  });

  test("component registry takes no names", async () => {
    const run = await runCli(
      ["component", "registry", "sonner", "--json"],
      cwd,
    );
    const error = errorOf(onlyEnvelope(run));
    expect(error.code).toBe(CLI_ERROR_CODE.INVALID_FLAG_VALUE);
    expect(error.param).toBe("sonner");
  });
});
