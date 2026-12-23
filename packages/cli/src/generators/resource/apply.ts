import type { Ctx, ResourceEntry } from "@anbase/scaffold";
import { BACKEND_DIR, withRootEnv } from "../../modules/paths";
import { RESOURCE_GENERATOR_ID, RESOURCE_GENERATOR_VERSION } from "./answers";
import type { ResourcePlan } from "./plan";
import type { ResolvedResource } from "./resolve";

/** The backend script that runs the generated tests with the workspace's .env. */
export const BACKEND_TEST_SCRIPT = {
  name: "test",
  command: withRootEnv("test"),
} as const;

/** Paths the plan would create or edit that exist already, so nothing is written. */
export async function existingTargets(
  ctx: Ctx,
  plan: ResourcePlan,
): Promise<string[]> {
  const present: string[] = [];
  for (const file of plan.files) {
    if (await ctx.exists(file.path)) present.push(file.path);
  }
  return present;
}

/** A failure partway, after this run wrote `written`; the project is as it was before the run. */
export class ResourceApplyError extends Error {
  constructor(
    readonly written: readonly string[],
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "ResourceApplyError";
  }
}

function entryOf(resource: ResolvedResource): ResourceEntry {
  return {
    generator: RESOURCE_GENERATOR_ID,
    version: RESOURCE_GENERATOR_VERSION,
    generatedAt: new Date().toISOString(),
    answers: { ...resource.answers },
  };
}

async function addTestScript(ctx: Ctx): Promise<void> {
  await ctx.patchPkg(BACKEND_DIR, (pkg) => {
    pkg.scripts ??= {};
    pkg.scripts[BACKEND_TEST_SCRIPT.name] ??= BACKEND_TEST_SCRIPT.command;
  });
}

const BACKEND_MANIFEST = `${BACKEND_DIR}/package.json`;

async function rollBack(
  ctx: Ctx,
  plan: ResourcePlan,
  created: readonly string[],
  backendManifest: string,
): Promise<void> {
  for (const path of created) await ctx.deleteFile(path);
  await ctx.write(BACKEND_MANIFEST, backendManifest, { overwrite: true });
  for (const edit of plan.edits) {
    await ctx.write(edit.path, edit.before, { overwrite: true });
  }
}

/**
 * Writes the plan: the resource's files, the shared session file when
 * absent, the barrel edits, the installs and the manifest record. A failure
 * deletes what this run created and puts the barrels and the backend's
 * package.json back; `bun.lock` is bun's, so a `bun install` settles it.
 */
export async function applyResource(
  ctx: Ctx,
  plan: ResourcePlan,
): Promise<void> {
  const created: string[] = [];
  const backendManifest = await ctx.read(BACKEND_MANIFEST);
  try {
    for (const file of [...plan.files, ...plan.shared]) {
      await ctx.write(file.path, file.content);
      created.push(file.path);
    }
    for (const edit of plan.edits) {
      await ctx.write(edit.path, edit.after, { overwrite: true });
    }
    if (plan.installs.length) await ctx.bunAdd(BACKEND_DIR, plan.installs);
    if (plan.context.resource.tests.length) await addTestScript(ctx);
  } catch (error) {
    await rollBack(ctx, plan, created, backendManifest);
    throw new ResourceApplyError(created, error);
  }
  ctx.manifest.resources = {
    ...ctx.manifest.resources,
    [plan.context.resource.name]: entryOf(plan.context.resource),
  };
  await ctx.saveManifest();
}
