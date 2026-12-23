import { environmentWorkerName } from "../../workers/name";
import type { WorkerDeployment } from "../plan";

// wrangler tags every Worker of a config that defines environments with its
// service, and an environment's Worker with its environment
// (wrangler 4.141 wrangler-dist/cli.js applyServiceAndEnvironmentTags), so a
// shell declaring the same tags stays a no-op plan after a deploy.
const SERVICE_TAG_PREFIX = "cf:service=";
const ENVIRONMENT_TAG_PREFIX = "cf:environment=";

export interface WorkerObservability {
  readonly enabled: boolean;
  readonly head_sampling_rate?: number;
}

/** A cloudflare_worker shell: the name, tags and Workers Logs setting a deploy writes. */
export interface WorkerShell {
  readonly name: string;
  readonly tags: readonly string[] | undefined;
  readonly observability: WorkerObservability;
}

// An environment's Worker exists only when the Worker lists environments, so it always has the service tag.
export function workerShell({ worker, target }: WorkerDeployment): WorkerShell {
  const service = `${SERVICE_TAG_PREFIX}${worker.name}`;
  if (target.environment === undefined) {
    return {
      name: worker.name,
      tags: worker.environments.length ? [service] : undefined,
      observability: worker.observability.topLevel,
    };
  }
  return {
    name: environmentWorkerName(worker.name, target.environment),
    tags: [service, `${ENVIRONMENT_TAG_PREFIX}${target.environment}`],
    observability:
      worker.observability.environments.get(target.environment) ??
      worker.observability.topLevel,
  };
}
