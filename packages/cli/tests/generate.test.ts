import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../src/commands/generate";

let cwd: string;

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "anbase-generate-test-"));
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

async function makeAnbaseRepoRoot(): Promise<void> {
  await writeFile(
    join(cwd, "package.json"),
    JSON.stringify({ name: "anbase" }),
  );
  await mkdir(join(cwd, "packages"), { recursive: true });
  await writeFile(join(cwd, "LICENSE"), "licence text\n");
}

describe("generateCommand", () => {
  test("unknown target is a usage error", async () => {
    const code = await generateCommand({
      target: "app",
      name: "widgets",
      description: undefined,
      dryRun: true,
      yes: true,
      cwd,
    });
    expect(code).toBe(2);
  });

  test("missing name is a usage error", async () => {
    const code = await generateCommand({
      target: "package",
      name: undefined,
      description: undefined,
      dryRun: true,
      yes: true,
      cwd,
    });
    expect(code).toBe(2);
  });

  test("refuses to run outside the anbase repo root", async () => {
    const code = await generateCommand({
      target: "package",
      name: "widgets",
      description: undefined,
      dryRun: true,
      yes: true,
      cwd,
    });
    expect(code).toBe(1);
  });

  test("dry run succeeds without writing anything", async () => {
    await makeAnbaseRepoRoot();
    const code = await generateCommand({
      target: "package",
      name: "widgets",
      description: "Widget things.",
      dryRun: true,
      yes: true,
      cwd,
    });
    expect(code).toBe(0);
  });
});
