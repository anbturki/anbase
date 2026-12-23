import type { Answers, Ctx } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import type { BuiltInModuleId } from "../../module-ids";
import { upgradeAnswerLine } from "../answer-flag";
import type { BackendWorkerContribution } from "../backend-workers/contributions";
import { replaceGenerated } from "../generated";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  BINDING_NAME_FORMAT,
  BINDING_NAME_PATTERN,
  backendWorkerEnvironments,
  bindingPlacement,
  checkEnvironments,
  checkKnownEnvironments,
  dropReleasedBinding,
  isEmpty,
  isR2Jurisdiction,
  type PerEnvironment,
  type PlacementKeys,
  parsePerEnvironment,
  perEnvironmentFormat,
  perEnvironmentPattern,
  R2_BUCKETS_FIELD,
  R2_JURISDICTIONS,
  type R2Jurisdiction,
  valueFor,
  WORKER_ENV_IMPORT,
  type WorkerBindings,
  workerBinding,
} from "../workers";
import type { StorageAnswers } from "./index";
import {
  STORAGE_CLIENT_0_2,
  STORAGE_CLIENT_0_3,
  WORKER_STORAGE_CLIENT_0_2,
  WORKER_STORAGE_CLIENT_0_3,
} from "./legacy-sources";
import {
  CURRENT_CLIENTS,
  RUN_WITH_BUCKET,
  type StorageClientOptions,
  storageClient,
  workerStorageClient,
} from "./sources";

export const STORAGE_PATH = `${BACKEND_DIR}/src/lib/storage.ts`;

/** Every client a storage module has generated, current or earlier, so any of them reads as generated. */
export const GENERATED_CLIENTS: readonly string[] = [
  ...CURRENT_CLIENTS,
  STORAGE_CLIENT_0_3,
  WORKER_STORAGE_CLIENT_0_3,
  STORAGE_CLIENT_0_2,
  WORKER_STORAGE_CLIENT_0_2,
];

const DIRECT_UPLOADS_DEFAULT = false;

export const directUploadsAnswerSpecs: AnswerSpecs = {
  directUploads: {
    kind: "boolean",
    description: `storage.ts also exports uploads(): presigned PUTs and multipart uploads straight to the bucket, signed with the S3 keys (on Workers too, where they also presign the R2 binding's GETs), so browsers upload files of any size without passing them through the backend (default: ${DIRECT_UPLOADS_DEFAULT}).`,
    default: DIRECT_UPLOADS_DEFAULT,
  },
};

/** The client storage's answers ask for; a recorded null counts as unset. */
export function storageClientOptions(answers: Answers): StorageClientOptions {
  const value = answers.directUploads ?? DIRECT_UPLOADS_DEFAULT;
  if (typeof value !== "boolean") {
    throw new Error(
      `storage: directUploads must be true or false, not ${String(value)}.`,
    );
  }
  return { directUploads: value };
}

const STORAGE_MODULE = "./storage";

const R2_DEFAULTS = {
  r2Binding: "BUCKET",
  r2Buckets: "",
  r2Jurisdiction: "",
} as const;

export const STORAGE_MODULE_ID = "storage" as const satisfies BuiltInModuleId;

/** The answer naming the existing bucket each backend Worker target binds. */
export const R2_BUCKETS_ANSWER =
  "r2Buckets" as const satisfies keyof typeof R2_DEFAULTS;

const R2_JURISDICTION_PATTERN = perEnvironmentPattern(
  `(?:${R2_JURISDICTIONS.join("|")})`,
);
const R2_JURISDICTION_FORMAT = `${perEnvironmentFormat(R2_JURISDICTIONS.join("|"))}; a bare one also applies to every environment without its own`;

// R2's bucket name rule (developers.cloudflare.com/r2/buckets/create-buckets/):
// lowercase letters, digits and hyphens, 3-63 characters, no hyphen at either end.
const BUCKET_NAME = "[a-z0-9][a-z0-9-]{1,61}[a-z0-9]";

const R2_BUCKETS_PATTERN = perEnvironmentPattern(BUCKET_NAME);
const R2_BUCKETS_FORMAT = perEnvironmentFormat("R2 bucket name");

const BUCKET_TYPE = "R2BucketLike";

export const r2AnswerSpecs: AnswerSpecs = {
  r2Binding: {
    kind: "text",
    pattern: BINDING_NAME_PATTERN,
    format: BINDING_NAME_FORMAT,
    description: `Name of the R2 binding on the backend Worker (default: ${R2_DEFAULTS.r2Binding}).`,
    default: R2_DEFAULTS.r2Binding,
  },
  r2Buckets: {
    kind: "text",
    pattern: R2_BUCKETS_PATTERN,
    format: R2_BUCKETS_FORMAT,
    description:
      "Existing R2 buckets the backend Worker binds, <env>:<bucket> per backend-workers environment plus an optional bare <bucket> for the top-level Worker; a bucket the account lacks fails the deploy, whose scripts turn wrangler's provisioning off (default: none, the Worker has no store).",
    default: R2_DEFAULTS.r2Buckets,
  },
  r2Jurisdiction: {
    kind: "text",
    pattern: R2_JURISDICTION_PATTERN,
    format: R2_JURISDICTION_FORMAT,
    description: `The jurisdiction each R2 bucket was created in (${R2_JURISDICTIONS.join(", ")}): a bare one for every Worker, <env>:<jurisdiction> for one environment (default: unset, R2's default location).`,
    default: R2_DEFAULTS.r2Jurisdiction,
  },
};

interface R2Plan {
  readonly binding: string;
  readonly buckets: PerEnvironment;
  readonly jurisdictions: PerEnvironment;
}

function resolveR2(answers: Answers): R2Plan {
  const binding = answers.r2Binding ?? R2_DEFAULTS.r2Binding;
  if (typeof binding !== "string" || !BINDING_NAME_PATTERN.test(binding)) {
    throw new Error(
      `storage: r2Binding must be ${BINDING_NAME_FORMAT}, not ${String(binding)}.`,
    );
  }
  const buckets = parsePerEnvironment(
    "storage: r2Buckets",
    answers.r2Buckets,
    R2_BUCKETS_PATTERN,
    R2_BUCKETS_FORMAT,
  );
  const jurisdictions = parsePerEnvironment(
    "storage: r2Jurisdiction",
    answers.r2Jurisdiction,
    R2_JURISDICTION_PATTERN,
    R2_JURISDICTION_FORMAT,
  );
  return { binding, buckets, jurisdictions };
}

function jurisdictionFor(
  plan: R2Plan,
  environment: string | undefined,
): R2Jurisdiction | undefined {
  const own =
    environment === undefined
      ? undefined
      : plan.jurisdictions.environments.get(environment);
  const jurisdiction = own ?? plan.jurisdictions.topLevel;
  if (jurisdiction === undefined || !isR2Jurisdiction(jurisdiction)) {
    return undefined;
  }
  return jurisdiction;
}

/** The bucket storage's answers name for a target (undefined: the top-level Worker); undefined when none is set. */
export function r2BucketFor(
  answers: Answers,
  environment: string | undefined,
): string | undefined {
  const { buckets } = resolveR2(answers);
  if (environment === undefined) return buckets.topLevel;
  return buckets.environments.get(environment);
}

/** The jurisdiction a target's bucket lives in, from storage's answers; undefined for R2's default. */
export function r2JurisdictionFor(
  answers: Answers,
  environment: string | undefined,
): R2Jurisdiction | undefined {
  return jurisdictionFor(resolveR2(answers), environment);
}

/** Throws on an invalid answer, and on buckets that do not match backend-workers' environments. */
export function checkR2Answers(ctx: Ctx, answers: Answers): R2Plan {
  const plan = resolveR2(answers);
  const environments = backendWorkerEnvironments(ctx);
  if (environments !== undefined) {
    checkEnvironments("storage: r2Buckets", plan.buckets, environments);
    checkKnownEnvironments(
      "storage: r2Jurisdiction",
      plan.jurisdictions.environments.keys(),
      environments,
    );
  }
  return plan;
}

function bindings(
  answers: Answers,
  environment: string | undefined,
): WorkerBindings {
  const plan = resolveR2(answers);
  const bucket = valueFor("storage: r2Buckets", plan.buckets, environment);
  if (bucket === undefined) return {};
  const binding = {
    binding: plan.binding,
    bucket_name: bucket,
    jurisdiction: jurisdictionFor(plan, environment),
  };
  return { r2_buckets: [binding] };
}

const R2_PLACEMENT = {
  binding: "r2Binding" satisfies keyof typeof R2_DEFAULTS,
  defaultBinding: R2_DEFAULTS.r2Binding,
  values: R2_BUCKETS_ANSWER,
} as const satisfies PlacementKeys;

/**
 * Removes the r2_buckets entry the `recorded` answers wrote where `next`
 * no longer writes it; entries under any other binding are the project's.
 */
export async function dropReleasedBucket(
  ctx: Ctx,
  recorded: Answers,
  next: Answers = {},
): Promise<void> {
  await dropReleasedBinding(
    ctx,
    STORAGE_MODULE_ID,
    R2_BUCKETS_FIELD,
    bindingPlacement(recorded, R2_PLACEMENT),
    bindingPlacement(next, R2_PLACEMENT),
  );
}

// Environments are validated to cover every Worker but the top level.
function bindingType(plan: R2Plan): string {
  if (plan.buckets.topLevel === undefined) return `${BUCKET_TYPE} | undefined`;
  return BUCKET_TYPE;
}

export const storageWorkerContribution: BackendWorkerContribution = {
  bindings,
  bindingTypes(answers) {
    const plan = resolveR2(answers);
    if (isEmpty(plan.buckets)) return { fields: {} };
    return {
      imports: [{ from: "@anbase/storage", types: [BUCKET_TYPE] }],
      fields: { [plan.binding]: bindingType(plan) },
    };
  },
  around(answers) {
    const plan = resolveR2(answers);
    if (isEmpty(plan.buckets)) return undefined;
    return {
      imports: [
        { from: STORAGE_MODULE, named: [RUN_WITH_BUCKET] },
        WORKER_ENV_IMPORT,
      ],
      layer: `(next) => ${RUN_WITH_BUCKET}(next, ${workerBinding(plan.binding)})`,
    };
  },
};

// The binding cannot say which bucket it is, so the S3 settings the signer
// uses cannot be checked against it: name the pairing that must hold.
function warnSignerBuckets(ctx: Ctx, answers: Answers, plan: R2Plan): void {
  if (!storageClientOptions(answers).directUploads) return;
  const buckets = [
    plan.buckets.topLevel,
    ...plan.buckets.environments.values(),
  ];
  const named = buckets.filter((bucket) => bucket !== undefined);
  if (named.length < 2) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.SIGNER_BUCKET_PER_ENVIRONMENT,
    `storage: directUploads signs every Worker's presigned URLs with its S3_BUCKET, so set it in each environment to the bucket r2Buckets binds there (${named.join(", ")}); a staging Worker with production's S3_BUCKET signs uploads into production.`,
  );
}

/** Resolves the store per request, while storage.ts is still as generated. */
export async function wireWorker(ctx: Ctx, answers: Answers): Promise<void> {
  const plan = checkR2Answers(ctx, answers);
  await replaceGenerated(
    ctx,
    STORAGE_PATH,
    GENERATED_CLIENTS,
    workerStorageClient(storageClientOptions(answers)),
  );
  warnSignerBuckets(ctx, answers, plan);
  if (!isEmpty(plan.buckets)) return;
  const namesBucket = upgradeAnswerLine<StorageAnswers>(
    STORAGE_MODULE_ID,
    "r2Buckets",
    "<bucket>",
  );
  warn(
    ctx,
    MODULE_WARNING_CODE.NO_WORKER_BUCKET,
    `storage: no r2Buckets, so the backend Worker has no bucket; its store falls back to S3, which only runs on Bun. Name one with ${namesBucket}.`,
    `Name an existing bucket with ${namesBucket}.`,
  );
}

export async function unwireWorker(ctx: Ctx, answers: Answers): Promise<void> {
  await replaceGenerated(
    ctx,
    STORAGE_PATH,
    GENERATED_CLIENTS,
    storageClient(storageClientOptions(answers)),
  );
}
