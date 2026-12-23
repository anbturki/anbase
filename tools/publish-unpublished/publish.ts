import { findUnpublished } from "../publish-drift/drift";
import type { RegistryPort } from "../publish-drift/registry";
import {
  publishOrder,
  readWorkspacePackages,
  type WorkspacePackage,
} from "./graph";
import { type ReleaseTagPort, releaseTag } from "./release-tag";

export type PublishPort = (entry: WorkspacePackage) => Promise<void>;

export interface PlanOptions {
  readonly packagesDir: string;
  readonly scope: string;
  readonly registry: RegistryPort;
}

/** The packages whose current version the registry lacks, dependencies first. */
export async function planPublish(
  options: PlanOptions,
): Promise<WorkspacePackage[]> {
  const ordered = publishOrder(
    readWorkspacePackages(options.packagesDir, options.scope),
  );
  const { unpublished } = await findUnpublished(options);
  const pending = new Set(unpublished.map((entry) => entry.name));
  return ordered.filter((entry) => pending.has(entry.name));
}

export interface RunOptions {
  readonly publish: PublishPort;
  /** Omit to publish without tagging. */
  readonly tags?: ReleaseTagPort;
  /** The commit each new tag points at. */
  readonly commit: string;
}

export interface RunResult {
  readonly published: readonly string[];
  readonly tagged: readonly string[];
}

/**
 * Publishes in order and stops at the first failure, since later packages may
 * pin the one that failed. Each package is tagged as soon as it is published,
 * so a later failure still leaves the earlier tags to push.
 */
export async function publishPlan(
  plan: readonly WorkspacePackage[],
  options: RunOptions,
): Promise<RunResult> {
  const published: string[] = [];
  const tagged: string[] = [];
  for (const entry of plan) {
    await options.publish(entry);
    const tag = releaseTag(entry);
    published.push(tag);
    if (options.tags === undefined || (await options.tags.exists(tag))) {
      continue;
    }
    await options.tags.create(tag, options.commit);
    tagged.push(tag);
  }
  return { published, tagged };
}

export interface ScriptPublisherOptions {
  readonly script: string;
  readonly registryUrl: string;
  readonly cwd: string;
}

export function createScriptPublisher(
  options: ScriptPublisherOptions,
): PublishPort {
  return async (entry) => {
    const child = Bun.spawn(
      ["bash", options.script, entry.dir, `--registry=${options.registryUrl}`],
      { cwd: options.cwd, stdio: ["inherit", "inherit", "inherit"] },
    );
    const exitCode = await child.exited;
    if (exitCode !== 0) {
      throw new Error(
        `${releaseTag(entry)}: ${options.script} exited with ${exitCode}`,
      );
    }
  };
}
