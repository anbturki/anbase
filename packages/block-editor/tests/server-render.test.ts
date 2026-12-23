import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

const fixture = fileURLToPath(
  new URL("./fixtures/server-render.tsx", import.meta.url),
);

// A subprocess, because this test file runs under the happy-dom preload and
// the point is a runtime with no window at all.
test("renders on a server with no window, and converts Markdown there", () => {
  const result = Bun.spawnSync(["bun", fixture], { stderr: "pipe" });
  expect(result.stderr.toString()).toBe("");
  expect(result.exitCode).toBe(0);
  const output = JSON.parse(result.stdout.toString());
  expect(output.hasWindow).toBe(false);
  expect(output.html).toContain('data-slot="block-editor"');
  expect(output.html).not.toContain("ProseMirror");
  expect(output.markdown).toBe('Use [tool id="a"]');
});
