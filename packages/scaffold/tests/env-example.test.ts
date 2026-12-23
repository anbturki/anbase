import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeEnv } from "../src/env-example";

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-env-"));
  path = join(dir, ".env.example");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("env.mergeEnv", () => {
  test("creates a new file when none exists", async () => {
    await mergeEnv(path, {
      DATABASE_URL: { description: "Postgres URL", required: true },
    });
    const text = await Bun.file(path).text();
    expect(text).toContain("DATABASE_URL=");
    expect(text).toContain("# Postgres URL");
    expect(text).toContain("# (required)");
  });

  test("appends new keys without touching existing lines", async () => {
    await Bun.write(path, "# header\n\nFOO=bar\n");
    await mergeEnv(path, { BAZ: { value: "qux" } });
    const text = await Bun.file(path).text();
    expect(text).toContain("# header");
    expect(text).toContain("FOO=bar");
    expect(text).toContain("BAZ=qux");
    expect(text.indexOf("FOO=bar")).toBeLessThan(text.indexOf("BAZ=qux"));
  });

  test("is idempotent for already-present keys", async () => {
    await Bun.write(path, "FOO=existing\n");
    await mergeEnv(path, { FOO: { value: "new" } });
    const text = await Bun.file(path).text();
    expect(text).toContain("FOO=existing");
    expect(text).not.toContain("FOO=new");
  });

  test("uses provided header when creating a new file", async () => {
    await mergeEnv(path, { A: {} }, { header: "# anbase env" });
    const text = await Bun.file(path).text();
    expect(text.startsWith("# anbase env")).toBe(true);
  });
});
