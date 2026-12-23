import type { Ctx } from "@anbase/scaffold";
import { CLIENT_DIR, OPENNEXT_PACKAGE } from "../paths";
import {
  appendTopLevelFields,
  environmentBlocks,
  installedCompatibilityDate,
  isRecord,
  NON_INHERITABLE_FIELDS,
  nodeModulesCandidates,
  OBSERVABILITY_FIELD,
  type ObservabilitySettings,
  type ServiceBinding,
  serviceForEnvironment,
  servicesIn,
  subdomainFields,
  type WorkerSettings,
  WRANGLER_CONFIG_FILE,
  type WranglerFields,
} from "../workers";
import { OPEN_NEXT_CONFIG, WRANGLER_CONFIG } from "./files";
import { type ClientServices, withTemplateServices } from "./services";

const TEMPLATES_DIR = `${OPENNEXT_PACKAGE}/templates`;

const R2_BUCKETS_BLOCK = /\n\t"r2_buckets": \[[\s\S]*?\n\t\],/;
// Cloudflare Images is billed; without the binding OpenNext serves the
// original image (@opennextjs/cloudflare dist/cli/templates/images.d.ts).
const IMAGES_BLOCK = /,\n\t"images": \{[\s\S]*?\n\t\}/;
const R2_IMPORT =
  'import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";';
const R2_CACHE_FIELD = "{\n\tincrementalCache: r2IncrementalCache,\n}";

async function readTemplate(ctx: Ctx, name: string): Promise<string> {
  for (const nodeModules of nodeModulesCandidates(CLIENT_DIR)) {
    const path = `${nodeModules}/${TEMPLATES_DIR}/${name}`;
    if (await ctx.exists(path)) return ctx.read(path);
  }
  throw new Error(
    `cloudflare-workers: ${TEMPLATES_DIR}/${name} is not installed; run \`bun install\` and re-apply.`,
  );
}

function replaceOrThrow(
  source: string,
  from: string | RegExp,
  to: string,
  what: string,
): string {
  const next = source.replace(from, to);
  if (next === source) {
    throw new Error(
      `cloudflare-workers: ${OPENNEXT_PACKAGE}'s template no longer has the expected ${what}; update this module for the new template.`,
    );
  }
  return next;
}

function templateServices(value: unknown): readonly ServiceBinding[] {
  const isService = (entry: unknown): entry is ServiceBinding =>
    isRecord(entry) &&
    typeof entry.binding === "string" &&
    typeof entry.service === "string";
  if (!Array.isArray(value) || !value.every(isService)) {
    throw new Error(
      `cloudflare-workers: ${OPENNEXT_PACKAGE}'s template no longer has the expected services list; update this module for the new template.`,
    );
  }
  return value;
}

// An environment inherits none of these, so each repeats the template's own,
// with the self-reference pointing at that environment's Worker.
function templateEnvironment(
  config: Record<string, unknown>,
  environment: string,
  worker: ClientWorker,
): WranglerFields {
  const block: WranglerFields = {
    [OBSERVABILITY_FIELD]: worker.observability.environments.get(environment),
  };
  for (const field of NON_INHERITABLE_FIELDS) {
    if (config[field] !== undefined) block[field] = config[field];
  }
  if (config.services !== undefined) {
    block.services = [
      ...templateServices(config.services).map((service) =>
        serviceForEnvironment(service, environment),
      ),
      ...servicesIn(worker.clientServices.services, environment),
    ];
  }
  return block;
}

export interface ClientWorker {
  readonly settings: WorkerSettings;
  readonly observability: ObservabilitySettings;
  readonly clientServices: ClientServices;
}

function withWorkerSettings(template: string, worker: ClientWorker): string {
  const { settings, observability } = worker;
  const parsed = Bun.JSONC.parse(template);
  if (!isRecord(parsed)) {
    throw new Error(
      `cloudflare-workers: ${OPENNEXT_PACKAGE}'s wrangler.jsonc template is not an object.`,
    );
  }
  if (parsed[OBSERVABILITY_FIELD] !== undefined) {
    throw new Error(
      `cloudflare-workers: ${OPENNEXT_PACKAGE}'s template now sets ${OBSERVABILITY_FIELD}; update this module for the new template.`,
    );
  }
  const config = withTemplateServices(
    template,
    worker.clientServices.services.topLevel,
  );
  if (config === null) {
    throw new Error(
      `cloudflare-workers: ${OPENNEXT_PACKAGE}'s template no longer has the expected services list; update this module for the new template.`,
    );
  }
  return appendTopLevelFields(config, {
    ...subdomainFields(settings),
    [OBSERVABILITY_FIELD]: observability.topLevel,
    env: environmentBlocks(settings.environments, (environment) =>
      templateEnvironment(parsed, environment, worker),
    ),
  });
}

// No R2 incremental cache: a bucket is live Cloudflare infrastructure the
// project creates on purpose (https://opennext.js.org/cloudflare/caching),
// not something a scaffold does as a side effect.
export async function writeWranglerConfig(
  ctx: Ctx,
  images: boolean,
  worker: ClientWorker,
): Promise<void> {
  const { settings } = worker;
  if (await ctx.exists(WRANGLER_CONFIG)) return;
  const template = await readTemplate(ctx, WRANGLER_CONFIG_FILE);
  const compatibilityDate =
    settings.compatibilityDate ??
    (await installedCompatibilityDate(ctx, CLIENT_DIR));
  const filled = template
    .replaceAll("<WORKER_NAME>", settings.name)
    .replaceAll("<COMPATIBILITY_DATE>", compatibilityDate);
  const withoutR2 = replaceOrThrow(
    filled,
    R2_BUCKETS_BLOCK,
    "",
    "r2_buckets block",
  );
  const config = images
    ? withoutR2
    : replaceOrThrow(withoutR2, IMAGES_BLOCK, "", "images block");
  await ctx.write(WRANGLER_CONFIG, withWorkerSettings(config, worker));
}

export async function writeOpenNextConfig(ctx: Ctx): Promise<void> {
  if (await ctx.exists(OPEN_NEXT_CONFIG)) return;
  const template = await readTemplate(ctx, "open-next.config.ts");
  const withoutImport = replaceOrThrow(
    template,
    R2_IMPORT,
    `// ${R2_IMPORT}`,
    "R2 cache import",
  );
  const withoutCache = replaceOrThrow(
    withoutImport,
    R2_CACHE_FIELD,
    "{\n\t// See https://opennext.js.org/cloudflare/caching to enable R2 caching.\n\t// incrementalCache: r2IncrementalCache,\n}",
    "incrementalCache field",
  );
  await ctx.write(OPEN_NEXT_CONFIG, withoutCache);
}
