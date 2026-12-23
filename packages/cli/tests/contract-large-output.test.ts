import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const CLI = join(import.meta.dir, "../src/index.ts");
const PIPE_CAPACITY = 64 * 1024;

describe("--json writes the whole envelope through a pipe", () => {
  test("an envelope larger than a pipe's buffer arrives whole and parses", async () => {
    // A shell pipe into cat, as an agent's shell reads it: Bun.spawn's own
    // stdout pipe does not show the short write.
    const proc = Bun.spawn(
      ["sh", "-c", `bun "${CLI}" list --json --limit 1000 </dev/null | cat`],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, code] = await Promise.all([
      new Response(proc.stdout).text(),
      proc.exited,
    ]);
    expect(code).toBe(0);
    expect(Buffer.byteLength(stdout)).toBeGreaterThan(PIPE_CAPACITY);
    expect(JSON.parse(stdout)).toMatchObject({ ok: true, command: "list" });
  });
});
