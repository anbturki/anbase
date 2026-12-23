import { DB_MODULE_ID, HYPERDRIVE_IDS_ANSWER } from "../../db/worker";
import { R2_BUCKETS_ANSWER, STORAGE_MODULE_ID } from "../../storage/worker";
import {
  type BootstrapContribution,
  PART_INSTANCE_SEPARATOR,
  partBase,
  partInstance,
  type SyncedOutput,
} from "../adapter";
import {
  ACCOUNT_ID,
  ACCOUNT_SCOPE,
  ACCOUNT_SCOPE_RESOURCES,
  type AccountToken,
  accountScopedId,
  bucketScopeResources,
  CLOUDFLARE_BOOTSTRAP_BASE,
  CLOUDFLARE_PROVIDERS,
  cloudflareCredentials,
  jobProvider,
  R2_LOCATIONS,
  tokenBlocks,
  tokenResource,
} from "../cloudflare-account";
import { TERRAFORM_MODULE_ID } from "../constants";
import type { DatabaseOrigin } from "../database/database-port";
import {
  attr,
  block,
  comment,
  expr,
  type HclBlock,
  type HclItem,
  obj,
  sections,
} from "../hcl";
import { IMPORT_ANSWERS, type ImportTarget, requiredId } from "../imports";
import { regionFor } from "../naming";
import {
  mergeParts,
  moduleCall,
  moduleSource,
  NO_PARTS,
  output,
  type RootParts,
} from "../parts";
import { valueIn } from "../per-environment";
import type { EnvironmentPlan } from "../plan";
import type { TerraformSettings } from "../settings";
import { bucketCredentials } from "./cloudflare-bucket-keys";
import { bucketModules } from "./cloudflare-bucket-module";
import {
  bucketArgs,
  bucketCalls,
  bucketModule,
  bucketModuleDir,
  R2_PROVIDERS,
  storageHasRules,
} from "./cloudflare-buckets";
import {
  tokenBuckets,
  tokenZones,
  ZONE_SCOPE_PREFIX,
} from "./cloudflare-extra-tokens";
import { cloudflareImportTarget } from "./cloudflare-imports";
import {
  cloudflareModules,
  moduleDir,
  WORKERS_INPUT,
} from "./cloudflare-modules";
import { type WorkerShell, workerShell } from "./cloudflare-shells";
import {
  CLOUDFLARE_PART,
  CLOUDFLARE_PARTS,
  CLOUDFLARE_TOKEN_JOBS,
  type CloudflarePart,
  isCloudflarePart,
  issuedTokens,
} from "./cloudflare-tokens";
import type { EdgeAdapter, EdgeRoot } from "./edge-port";

const TOKEN_GROUP = "api";
const TOKEN_VALUES_OUTPUT = `${TOKEN_GROUP}_token_values`;

const OUTPUTS = {
  workers: "worker_names",
  hyperdrive: { name: "hyperdrive_id", value: "module.hyperdrive.id" },
  r2: { name: "r2_bucket", value: "module.r2.name" },
} as const satisfies Record<CloudflarePart, unknown>;

const WORKER_MODULE_PREFIX = "worker_";

// One module call per Worker, so each Worker has an address a removed block
// can name: removed cannot name one for_each instance.
function workerModule(workerName: string): string {
  return `${WORKER_MODULE_PREFIX}${workerName.replaceAll("-", "_")}`;
}

function workerPart(workerName: string): string {
  return `${CLOUDFLARE_PART.workers}${PART_INSTANCE_SEPARATOR}${workerName}`;
}

function moduleOf(part: string): string {
  const instance = partInstance(part);
  if (instance === undefined) return part;
  switch (partBase(part)) {
    case CLOUDFLARE_PART.workers:
      return workerModule(instance);
    case CLOUDFLARE_PART.r2:
      return bucketModule(instance);
    default:
      return part;
  }
}

/** The answers each part's output feeds: one value per backend Worker target. */
const SYNCED_ANSWERS = {
  hyperdrive: `${DB_MODULE_ID}.${HYPERDRIVE_IDS_ANSWER}`,
  r2: `${STORAGE_MODULE_ID}.${R2_BUCKETS_ANSWER}`,
} as const;

function providersFor(part: CloudflarePart): HclItem {
  return attr(
    "providers",
    obj([attr("cloudflare", expr(`cloudflare.${part}`))]),
  );
}

function source(
  settings: TerraformSettings,
  part: CloudflarePart,
  environment: string,
): string {
  return moduleSource(settings, moduleDir(settings, part, environment));
}

function workerEntry(worker: WorkerShell) {
  return attr(
    worker.name,
    obj([
      attr("tags", worker.tags === undefined ? undefined : [...worker.tags]),
      attr(
        "observability",
        obj([
          attr("enabled", worker.observability.enabled),
          attr("head_sampling_rate", worker.observability.head_sampling_rate),
        ]),
      ),
    ]),
  );
}

function workerCalls(
  settings: TerraformSettings,
  environment: EnvironmentPlan,
): Map<string, HclBlock> {
  const part = CLOUDFLARE_PART.workers;
  const calls = new Map<string, HclBlock>();
  for (const shell of environment.workers.map(workerShell)) {
    const call = moduleCall(
      workerModule(shell.name),
      source(settings, part, environment.environment),
      providersFor(part),
      [
        attr("account_id", ACCOUNT_ID),
        attr(WORKERS_INPUT, obj([workerEntry(shell)])),
      ],
    );
    calls.set(workerPart(shell.name), call);
  }
  return calls;
}

function hyperdriveCall(
  settings: TerraformSettings,
  environment: EnvironmentPlan,
  origin: DatabaseOrigin | undefined,
): HclBlock | undefined {
  if (!environment.pooledConnection || origin === undefined) return undefined;
  const part = CLOUDFLARE_PART.hyperdrive;
  const name = environment.environment;
  return moduleCall(
    part,
    source(settings, part, name),
    providersFor(part),
    sections(
      [
        attr("account_id", ACCOUNT_ID),
        attr("name", `${settings.namePrefix}-${name}`),
        attr("caching_disabled", !valueIn(settings.hyperdriveCaching, name)),
      ],
      [
        comment(
          "The direct host, not a pooler: Hyperdrive pools connections itself.",
        ),
        attr("scheme", origin.scheme),
        attr("host", expr(origin.host)),
        attr("port", origin.port),
        attr("database", expr(origin.database)),
        attr("user", expr(origin.user)),
        attr("password", expr(origin.password)),
      ],
    ),
  );
}

function r2Call(
  settings: TerraformSettings,
  environment: EnvironmentPlan,
): HclBlock | undefined {
  const store = environment.objectStore;
  if (store === undefined) return undefined;
  const part = CLOUDFLARE_PART.r2;
  const name = environment.environment;
  // With rules the bucket moves to the bucket module; its address inside the
  // module call stays cloudflare_r2_bucket.this.
  if (storageHasRules(settings, name)) {
    const target = { environment: name, ...store, location: undefined };
    return moduleCall(
      part,
      moduleSource(settings, bucketModuleDir(settings, name)),
      R2_PROVIDERS,
      bucketArgs(settings, target),
    );
  }
  return moduleCall(part, source(settings, part, name), providersFor(part), [
    attr("account_id", ACCOUNT_ID),
    attr("name", store.name),
    attr("location", regionFor(settings, part, name)),
    attr("jurisdiction", store.jurisdiction),
  ]);
}

/** Module calls by part id: `workers/<name>` per Worker, then hyperdrive and r2. */
function calls(
  settings: TerraformSettings,
  environment: EnvironmentPlan,
  origin: DatabaseOrigin | undefined,
): ReadonlyMap<string, HclBlock> {
  const out = workerCalls(settings, environment);
  const hyperdrive = hyperdriveCall(settings, environment, origin);
  if (hyperdrive !== undefined) out.set(CLOUDFLARE_PART.hyperdrive, hyperdrive);
  const r2 = r2Call(settings, environment);
  if (r2 !== undefined) out.set(CLOUDFLARE_PART.r2, r2);
  for (const [part, call] of bucketCalls(settings, environment)) {
    out.set(part, call);
  }
  return out;
}

function partProvider(part: string): RootParts {
  const job = partBase(part);
  return jobProvider(job, `The ${job} token bootstrap issues.`);
}

function ownerWarning(
  origin: DatabaseOrigin | undefined,
  rendered: readonly string[],
): string[] {
  const asOwner =
    rendered.includes(CLOUDFLARE_PART.hyperdrive) && origin?.asOwner === true;
  if (!asOwner) return [];
  return [
    `${TERRAFORM_MODULE_ID}: Hyperdrive connects as the database owner, which can change the schema; give the runtime its own role with --answer ${DB_MODULE_ID}.appRole=<role> (or ${TERRAFORM_MODULE_ID}.appRole).`,
  ];
}

function syncedOutputs(rendered: readonly string[]): SyncedOutput[] {
  const synced: SyncedOutput[] = [];
  if (rendered.includes(CLOUDFLARE_PART.hyperdrive)) {
    synced.push({
      answer: SYNCED_ANSWERS.hyperdrive,
      output: OUTPUTS.hyperdrive.name,
    });
  }
  if (rendered.includes(CLOUDFLARE_PART.r2)) {
    synced.push({ answer: SYNCED_ANSWERS.r2, output: OUTPUTS.r2.name });
  }
  return synced;
}

function outputsFor(rendered: readonly string[]): HclItem[] {
  const workers = rendered
    .filter((part) => partBase(part) === CLOUDFLARE_PART.workers)
    .map((part) => `module.${moduleOf(part)}.names`);
  const outputs: HclItem[] = [];
  if (workers.length) {
    outputs.push(output(OUTPUTS.workers, `concat(${workers.join(", ")})`));
  }
  for (const part of [CLOUDFLARE_PART.hyperdrive, CLOUDFLARE_PART.r2]) {
    if (rendered.includes(part)) {
      outputs.push(output(OUTPUTS[part].name, OUTPUTS[part].value));
    }
  }
  return outputs;
}

function environmentRoot(
  settings: TerraformSettings,
  environment: EnvironmentPlan,
  origin: DatabaseOrigin | undefined,
): EdgeRoot {
  const found = calls(settings, environment, origin);
  const rendered = [...found.keys()];
  const warnings = ownerWarning(origin, rendered);
  if (!rendered.length) {
    return { parts: NO_PARTS, rendered, synced: [], warnings };
  }
  const parts: RootParts = {
    ...mergeParts(...rendered.map(partProvider)),
    main: [...found.values()],
    outputs: outputsFor(rendered),
  };
  return { parts, rendered, synced: syncedOutputs(rendered), warnings };
}

const KEY_SCRIPT = `for job in $(jq -r '.${TOKEN_VALUES_OUTPUT}.value | keys[]' <<<"$outputs"); do
  write_key "CLOUDFLARE_$(upper "$job")_API_TOKEN" ".${TOKEN_VALUES_OUTPUT}.value.$job"
done`;

const TOKEN_IMPORT_PREFIX = "token/";

/** `bootstrapImports` entries `token/<key>=<token id>` for the tokens this set issues. */
function tokenImports(
  settings: TerraformSettings,
  group: string,
  tokens: readonly { readonly key: string }[],
): Map<string, ImportTarget> {
  const out = new Map<string, ImportTarget>();
  for (const { item, id } of settings.bootstrapImports) {
    if (!item.startsWith(TOKEN_IMPORT_PREFIX)) continue;
    const key = item.slice(TOKEN_IMPORT_PREFIX.length);
    if (!tokens.some((token) => token.key === key)) continue;
    const tokenId = requiredId(IMPORT_ANSWERS.bootstrap, item, id, "token id");
    out.set(item, {
      to: `${tokenResource(group)}["${key}"]`,
      id: accountScopedId(tokenId),
    });
  }
  return out;
}

function zoneLabel(zone: string): string {
  return `zone_${zone.replace(/[.-]/g, "_")}`;
}

// A zone is looked up by name on the account, so the answers name zones the
// way people do (cloudflare/cloudflare 5.25 data source cloudflare_zone).
function zoneLookup(zone: string): HclBlock {
  return block(
    "data",
    ["cloudflare_zone", zoneLabel(zone)],
    [
      attr(
        "filter",
        obj([
          attr("name", zone),
          attr("account", obj([attr("id", ACCOUNT_ID)])),
        ]),
      ),
    ],
  );
}

// developers.cloudflare.com/fundamentals/api/how-to/create-via-api/
function zoneResources(zone: string): string {
  return `jsonencode({ "com.cloudflare.api.account.zone.\${data.cloudflare_zone.${zoneLabel(zone)}.zone_id}" = "*" })`;
}

function tokenScopes(
  tokens: readonly AccountToken[],
  zones: readonly string[],
): Record<string, string> {
  const zoneScopes = zones.map((zone) => [
    `${ZONE_SCOPE_PREFIX}${zone}`,
    zoneResources(zone),
  ]);
  const bucketScopes = tokenBuckets(tokens).map((bucket) => [
    bucket.scope,
    bucketScopeResources(bucket.name, bucket.jurisdiction),
  ]);
  return {
    [ACCOUNT_SCOPE]: ACCOUNT_SCOPE_RESOURCES,
    ...Object.fromEntries(zoneScopes),
    ...Object.fromEntries(bucketScopes),
  };
}

function bootstrap(
  settings: TerraformSettings,
  used: ReadonlySet<string>,
): BootstrapContribution | undefined {
  const bases = new Set([...used].map(partBase));
  const parts = CLOUDFLARE_PARTS.filter((part) => bases.has(part));
  const tokens = issuedTokens(settings, parts);
  if (!tokens.length) return undefined;
  const zones = tokenZones(tokens);
  const set = tokenBlocks({
    group: TOKEN_GROUP,
    tokens,
    scopes: tokenScopes(tokens, zones),
  });
  const credentials = bucketCredentials(TOKEN_GROUP, tokens);
  const outputs = [
    ...set.outputs,
    comment(
      "An imported token has no value in state; its secret is already in the keys dir.",
    ),
    output(
      TOKEN_VALUES_OUTPUT,
      `{ for key, token in ${tokenResource(TOKEN_GROUP)} : key => token.value }`,
      true,
    ),
    ...credentials.outputs,
  ];
  return {
    parts: mergeParts(CLOUDFLARE_BOOTSTRAP_BASE, {
      ...NO_PARTS,
      outputs,
      files: { "tokens.tf": [...zones.map(zoneLookup), ...set.items] },
    }),
    keyScript: [KEY_SCRIPT, credentials.keyScript]
      .filter((script) => script !== "")
      .join("\n"),
    secretOutputs: [TOKEN_VALUES_OUTPUT, ...credentials.secretOutputs],
    imports: tokenImports(settings, TOKEN_GROUP, tokens),
  };
}

export const cloudflareEdge: EdgeAdapter = {
  summary:
    "a Worker shell per Workers module, a Hyperdrive in front of the database and an R2 bucket for storage, each managed with its own scoped token",
  tokenJobs: CLOUDFLARE_TOKEN_JOBS,
  parts: CLOUDFLARE_PARTS,
  providers: CLOUDFLARE_PROVIDERS,
  regionTargets: { [CLOUDFLARE_PART.r2]: R2_LOCATIONS },
  moduleOf,
  destroyable: () => true,
  retained: (_settings, _environment, part) => partProvider(part),
  tfEnvironment: cloudflareCredentials,
  importTarget: (_plan, environment, part, id) =>
    cloudflareImportTarget(environment, part, id, moduleOf),
  environmentRoot,
  modules: (settings, rendered) =>
    new Map([
      ...cloudflareModules(settings, rendered, isCloudflarePart),
      ...bucketModules(settings, rendered),
    ]),
  bootstrap,
};
