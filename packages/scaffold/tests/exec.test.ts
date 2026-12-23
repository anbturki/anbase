import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { EXEC_OUTPUT, type ExecOptions, exec } from "../src/exec";

const EXEC_MODULE = join(import.meta.dir, "../src/exec.ts");
const CHILD_LINE = "from-child";

/** Runs `exec` in a fresh process, so its inherited streams are the ones read here. */
async function streamsOf(
  opts: ExecOptions,
): Promise<{ stdout: string; stderr: string }> {
  const inner = `process.stdout.write(${JSON.stringify(CHILD_LINE)})`;
  const script = `import { exec } from ${JSON.stringify(EXEC_MODULE)}; await exec("bun", ["-e", ${JSON.stringify(inner)}], ${JSON.stringify(opts)});`;
  const proc = Bun.spawn(["bun", "-e", script], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  await proc.exited;
  return { stdout, stderr };
}

describe("exec", () => {
  test("pipes stdin to the command", async () => {
    const { stdout } = await exec("cat", [], {
      stdin: "piped\n",
      silent: true,
    });
    expect(stdout).toBe("piped\n");
  });

  test("gives the command no stdin by default", async () => {
    const { stdout } = await exec("cat", [], { silent: true });
    expect(stdout).toBe("");
  });

  test("inherits stdout by default", async () => {
    expect(await streamsOf({})).toEqual({ stdout: CHILD_LINE, stderr: "" });
  });

  test("writes the command's stdout to stderr with output stderr", async () => {
    expect(await streamsOf({ output: EXEC_OUTPUT.stderr })).toEqual({
      stdout: "",
      stderr: CHILD_LINE,
    });
  });

  test("captures stdout with silent, whatever the output", async () => {
    const result = await exec("bun", ["-e", `process.stdout.write("x")`], {
      silent: true,
      output: EXEC_OUTPUT.stderr,
    });
    expect(result.stdout).toBe("x");
  });
});
