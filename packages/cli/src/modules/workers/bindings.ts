import { environmentWorkerName } from "./name";

/** wrangler's `hyperdrive` entry (config-schema.json). */
export interface HyperdriveBinding {
  readonly binding: string;
  readonly id: string;
}

// developers.cloudflare.com/r2/reference/data-location/, and wrangler's own
// JURISDICTION_CHOICES (wrangler-dist/cli.js). A bucket's jurisdiction is
// fixed when it is created, and its binding must name the same one.
export const R2_JURISDICTIONS = ["eu", "fedramp", "us"] as const;
export type R2Jurisdiction = (typeof R2_JURISDICTIONS)[number];

export function isR2Jurisdiction(value: string): value is R2Jurisdiction {
  return R2_JURISDICTIONS.some((jurisdiction) => jurisdiction === value);
}

/**
 * wrangler's `r2_buckets` entry. Naming the bucket does not stop wrangler
 * creating it: deploy creates a missing one unless NO_PROVISION_FLAG is passed.
 */
export interface R2BucketBinding {
  readonly binding: string;
  readonly bucket_name: string;
  readonly jurisdiction?: R2Jurisdiction;
}

/** wrangler's `services` entry. `service` is the top-level Worker's name; environments append `-<env>`. */
export interface ServiceBinding {
  readonly binding: string;
  readonly service: string;
  readonly entrypoint?: string;
}

/** wrangler's `workflows` entry (config-schema.json `WorkflowBinding`). */
export interface WorkflowBindingEntry {
  readonly binding: string;
  readonly name: string;
  readonly class_name: string;
  readonly schedules?: readonly string[];
}

/** wrangler's `send_email` entry (config-schema.json): `name`, where the others say `binding`. */
export interface SendEmailBindingEntry {
  readonly name: string;
  readonly allowed_sender_addresses?: readonly string[];
  readonly allowed_destination_addresses?: readonly string[];
  readonly remote?: boolean;
}

/** wrangler's `durable_objects.bindings` entry (config-schema.json `DurableObjectBindings`): `name`, like send_email. */
export interface DurableObjectBindingEntry {
  readonly name: string;
  readonly class_name: string;
}

/** wrangler's `durable_objects`: an object holding the binding list. */
export interface DurableObjectsField {
  readonly bindings: readonly DurableObjectBindingEntry[];
}

/** wrangler's `containers` entry (config-schema.json `ContainerApp`): the fields anbase writes, keyed by `class_name`. */
export interface ContainerEntry {
  readonly class_name: string;
  readonly image: string;
  readonly image_build_context?: string;
  readonly instance_type: string;
  readonly max_instances: number;
}

export interface WorkerBindings {
  readonly hyperdrive?: readonly HyperdriveBinding[];
  readonly r2_buckets?: readonly R2BucketBinding[];
  readonly services?: readonly ServiceBinding[];
  readonly workflows?: readonly WorkflowBindingEntry[];
  readonly send_email?: readonly SendEmailBindingEntry[];
  readonly durable_objects?: DurableObjectsField;
  readonly containers?: readonly ContainerEntry[];
}

export const WORKER_BINDING_FIELDS = [
  "hyperdrive",
  "r2_buckets",
  "services",
  "workflows",
] as const satisfies readonly (keyof WorkerBindings)[];

/** wrangler's key for the per-environment blocks. */
export const ENV_FIELD = "env";

/** Owned entry by entry, by binding (`named-lists.ts`), so a project's own Hyperdrive configurations stay. */
export const HYPERDRIVE_FIELD =
  "hyperdrive" as const satisfies keyof WorkerBindings;

/** Owned entry by entry, by binding (`named-lists.ts`), so a project's own buckets stay. */
export const R2_BUCKETS_FIELD =
  "r2_buckets" as const satisfies keyof WorkerBindings;

/** Owned entry by entry, by binding (`named-lists.ts`), so a project's own services stay. */
export const SERVICES_FIELD =
  "services" as const satisfies keyof WorkerBindings;

/** Owned entry by entry, by binding (`named-lists.ts`), so a project's own Workflows stay. */
export const WORKFLOWS_FIELD =
  "workflows" as const satisfies keyof WorkerBindings;

/** Owned entry by entry, by name (`named-lists.ts`), so a project's own entries stay. */
export const SEND_EMAIL_FIELD =
  "send_email" as const satisfies keyof WorkerBindings;

/** Its `bindings` list is owned entry by entry, by name (`named-lists.ts`), so a project's own Durable Objects stay. */
export const DURABLE_OBJECTS_FIELD =
  "durable_objects" as const satisfies keyof WorkerBindings;

/** Owned entry by entry, by class name (`named-lists.ts`), so a project's own containers stay. */
export const CONTAINERS_FIELD =
  "containers" as const satisfies keyof WorkerBindings;

// Every field wrangler reads with `notInheritable` (wrangler 4.137.0
// wrangler-dist/cli.js normalizeAndValidateEnvironment): an `env.<e>` block
// that leaves one out has none of it.
export const NON_INHERITABLE_FIELDS = [
  "vars",
  "secrets",
  "define",
  "durable_objects",
  "workflows",
  "kv_namespaces",
  "cloudchamber",
  "containers",
  "send_email",
  "queues",
  "connect",
  "r2_buckets",
  "d1_databases",
  "vectorize",
  "ai_search_namespaces",
  "ai_search",
  "agent_memory",
  "hyperdrive",
  "services",
  "analytics_engine_datasets",
  "dispatch_namespaces",
  "mtls_certificates",
  "tail_consumers",
  "streaming_tail_consumers",
  "unsafe",
  "browser",
  "ai",
  "images",
  "stream",
  "media",
  "pipelines",
  "secrets_store_secrets",
  "artifacts",
  "unsafe_hello_world",
  "flagship",
  "worker_loaders",
  "ratelimits",
] as const;

export function serviceForEnvironment(
  service: ServiceBinding,
  environment: string,
): ServiceBinding {
  return {
    ...service,
    service: environmentWorkerName(service.service, environment),
  };
}

type BindingField =
  | (typeof WORKER_BINDING_FIELDS)[number]
  | typeof SEND_EMAIL_FIELD;
type BindingEntry<F extends BindingField> = NonNullable<
  WorkerBindings[F]
>[number];

function collect<F extends BindingField>(
  parts: readonly WorkerBindings[],
  field: F,
): readonly BindingEntry<F>[] | undefined {
  const entries: BindingEntry<F>[] = [];
  for (const part of parts) {
    const list: readonly BindingEntry<F>[] = part[field] ?? [];
    entries.push(...list);
  }
  return entries.length ? entries : undefined;
}

function bindingNames(bindings: WorkerBindings): string[] {
  const names: string[] = [];
  for (const field of WORKER_BINDING_FIELDS) {
    for (const { binding } of bindings[field] ?? []) names.push(binding);
  }
  for (const { name } of bindings.send_email ?? []) names.push(name);
  for (const { name } of bindings.durable_objects?.bindings ?? []) {
    names.push(name);
  }
  return names;
}

function assertUniqueNames(bindings: WorkerBindings): void {
  const seen = new Set<string>();
  for (const name of bindingNames(bindings)) {
    if (seen.has(name)) {
      throw new Error(`Worker binding ${name} is declared twice.`);
    }
    seen.add(name);
  }
}

function collectDurableObjects(
  parts: readonly WorkerBindings[],
): DurableObjectsField | undefined {
  const bindings = parts.flatMap(
    (part) => part.durable_objects?.bindings ?? [],
  );
  return bindings.length ? { bindings } : undefined;
}

/** Concatenates each field, leaving out empty ones, and rejects a binding name used twice. */
export function mergeBindings(
  parts: readonly WorkerBindings[],
): WorkerBindings {
  const merged: WorkerBindings = {
    hyperdrive: collect(parts, "hyperdrive"),
    r2_buckets: collect(parts, "r2_buckets"),
    services: collect(parts, "services"),
    workflows: collect(parts, "workflows"),
    send_email: collect(parts, "send_email"),
    durable_objects: collectDurableObjects(parts),
  };
  assertUniqueNames(merged);
  return merged;
}
