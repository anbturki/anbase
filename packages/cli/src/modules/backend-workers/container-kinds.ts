/**
 * The named instance types wrangler accepts for a container
 * (config-schema.json `ContainerApp.instance_type`, wrangler 4.147), from
 * the smallest; `lite` is wrangler's default.
 */
export const CONTAINER_INSTANCE_TYPES = [
  "lite",
  "basic",
  "standard-1",
  "standard-2",
  "standard-3",
  "standard-4",
] as const;
export type ContainerInstanceType = (typeof CONTAINER_INSTANCE_TYPES)[number];

/** The pinned `@cloudflare/containers`: 0.x, so pinned exactly. */
export const CONTAINERS_PACKAGE = "@cloudflare/containers";
export const CONTAINERS_VERSION = "0.3.7";

/** The packages the container answers install with ctx.bunAdd, at the range they install. */
export const CONTAINERS_EXTERNAL_PACKAGES = [
  { name: CONTAINERS_PACKAGE, range: CONTAINERS_VERSION },
] as const;

export function containersSpec(): string {
  return `${CONTAINERS_PACKAGE}@${CONTAINERS_VERSION}`;
}

export interface ContainerSpec {
  /** The Durable Object binding the container class is reached through. */
  readonly binding: string;
  readonly className: string;
  /** A Dockerfile path relative to the backend, a directory holding one, or an image reference. */
  readonly image: string;
  /** Whether `image` is the default path, whose Dockerfile and job script anbase seeds. */
  readonly seeded: boolean;
  /** wrangler's image_build_context, relative to the backend; undefined: the Dockerfile's directory. */
  readonly buildContext: string | undefined;
  readonly instanceType: ContainerInstanceType;
  readonly maxInstances: number;
  readonly sleepAfter: string;
  readonly internet: boolean;
  /** Hosts the container may reach besides the report host; empty: no allowlist. */
  readonly allowedHosts: readonly string[];
}

export interface ContainerPlan {
  readonly containers: readonly ContainerSpec[];
  /** Where the default Dockerfiles live, relative to the backend. */
  readonly dir: string;
  /** The virtual host a container posts its report to. */
  readonly reportHost: string;
  /** The event a report is sent under, suffixed with the job id. */
  readonly doneEvent: string;
  /** The prefix of the variables a job container is started with. */
  readonly envPrefix: string;
  /** The Workflow bindings a container may report to; the first is the default. */
  readonly workflows: readonly string[];
}

export const NO_CONTAINERS: ContainerPlan = {
  containers: [],
  dir: "",
  reportHost: "",
  doneEvent: "",
  envPrefix: "",
  workflows: [],
};

export function hasContainers(plan: ContainerPlan | undefined): boolean {
  return plan !== undefined && plan.containers.length > 0;
}
