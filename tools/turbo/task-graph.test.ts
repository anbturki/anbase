import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dir, "..", "..");
const DRY_RUN_TIMEOUT_MS = 60_000;

type DryRunTask = {
  taskId: string;
  package: string;
  task: string;
  dependencies: string[];
  outputs: string[] | null;
  excludedOutputs: string[] | null;
  inputs: Record<string, string>;
};

function dryRun(args: readonly string[]): DryRunTask[] {
  const result = Bun.spawnSync(
    ["bunx", "turbo", "run", ...args, "--dry=json"],
    {
      cwd: REPO_ROOT,
      stderr: "pipe",
    },
  );
  if (result.exitCode !== 0) {
    throw new Error(`turbo dry run failed: ${result.stderr.toString()}`);
  }
  const plan: { tasks: DryRunTask[] } = JSON.parse(result.stdout.toString());
  return plan.tasks;
}

describe("turbo task graph", () => {
  test(
    "a package's typecheck waits for its own build, which empties dist first",
    () => {
      const tasks = dryRun(["typecheck"]);
      const builds = tasks.filter((t) => t.task === "build");
      const built = new Set(builds.map((t) => t.package));
      const waitsForOwnBuild = (t: DryRunTask) =>
        t.dependencies.includes(`${t.package}#build`);
      const racing = tasks
        .filter((t) => t.task === "typecheck" && built.has(t.package))
        .filter((t) => !waitsForOwnBuild(t))
        .map((t) => t.taskId);

      expect(built.has("@anbase/logger")).toBe(true);
      expect(racing).toEqual([]);
    },
    DRY_RUN_TIMEOUT_MS,
  );

  test(
    "site#build declares what next build and the Worker bundle write",
    () => {
      const site = dryRun(["build", "--filter=site"]).find(
        (t) => t.taskId === "site#build",
      );

      expect(site?.outputs).toEqual([".next/**", "dist/**", "out/**"]);
      expect(site?.excludedOutputs).toEqual([".next/cache/**", ".next/dev/**"]);
    },
    DRY_RUN_TIMEOUT_MS,
  );

  test(
    "a package's build hashes its skill, which dist/docs is written from",
    () => {
      const build = dryRun(["build", "--filter=@anbase/slug"]).find(
        (t) => t.taskId === "@anbase/slug#build",
      );

      const inputs = Object.keys(build?.inputs ?? {});
      expect(inputs).toContain(
        "../../plugins/anbase-kit/skills/anbase-slug/SKILL.md",
      );
      expect(inputs).toContain("../../docs/mcp-server/src/package-docs.ts");
      expect(inputs).not.toContain(
        "../../plugins/anbase-kit/skills/anbase-auth/SKILL.md",
      );
      expect(inputs).toContain("src/index.ts");
    },
    DRY_RUN_TIMEOUT_MS,
  );
});
