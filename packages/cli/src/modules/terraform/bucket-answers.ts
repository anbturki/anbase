import {
  R2_CORS_MAX_AGE_MAX,
  RULE_ENTRY_SEPARATOR,
  TERRAFORM_MODULE_ID,
} from "./constants";
import { lifecycleRuleId, R2_MULTIPART_ABORT_DAYS } from "./r2-rules";

/** A bucket an environment root creates on its own, apart from storage's. */
export interface R2BucketSetting {
  readonly environment: string;
  readonly name: string;
  /** undefined: the root's `r2` region, else R2's choice. */
  readonly location: string | undefined;
  /** undefined: R2's default jurisdiction. */
  readonly jurisdiction: string | undefined;
}

/** One CORS rule of a bucket: the methods and origins a browser may use. */
export interface R2CorsRule {
  readonly methods: readonly string[];
  readonly origins: readonly string[];
}

/** One lifecycle rule: objects under `prefix` are deleted `days` after upload. */
export interface R2LifecycleRule {
  readonly prefix: string;
  readonly days: number;
}

/** The buckets `terraform.r2Buckets` names, and the rules of any bucket a root creates, by `<env>:<bucket>`. */
export interface R2BucketSettings {
  readonly buckets: readonly R2BucketSetting[];
  readonly cors: ReadonlyMap<string, readonly R2CorsRule[]>;
  readonly corsHeaders: ReadonlyMap<string, readonly string[]>;
  readonly corsExposeHeaders: ReadonlyMap<string, readonly string[]>;
  readonly corsMaxAge: ReadonlyMap<string, number>;
  readonly lifecycle: ReadonlyMap<string, readonly R2LifecycleRule[]>;
  /** Days before an unfinished multipart upload is aborted, for every bucket with lifecycle rules, with per-bucket overrides. */
  readonly multipartAbortDays: {
    readonly fallback: number;
    readonly overrides: ReadonlyMap<string, number>;
  };
}

export interface R2BucketAnswers {
  readonly r2Buckets: string;
  readonly r2Cors: string;
  readonly r2CorsHeaders: string;
  readonly r2CorsExposeHeaders: string;
  readonly r2CorsMaxAge: string;
  readonly r2Lifecycle: string;
  readonly r2MultipartAbortDays: string;
}

const FIELD_SEPARATOR = ":";
const VALUE_SEPARATOR = ",";

/** How many `:`-separated fields each entry has; the last may hold `:` itself (an origin). */
const FIELD_COUNTS = {
  cors: 4,
  /** `<env>:<bucket>:<value>`: headers, a max age, an abort override. */
  oneValue: 3,
  lifecycle: 4,
} as const;

function label(key: string): string {
  return `${TERRAFORM_MODULE_ID}: ${key}`;
}

export function bucketKey(environment: string, bucket: string): string {
  return `${environment}${FIELD_SEPARATOR}${bucket}`;
}

function split(value: string, separator: string): string[] {
  return value === "" ? [] : value.split(separator);
}

function orUndefined(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}

// Each entry was matched by its answer's pattern, so the fields are there.
function fields(entry: string, count: number): string[] {
  const parts = entry.split(FIELD_SEPARATOR);
  const head = parts.slice(0, count - 1);
  return [...head, parts.slice(count - 1).join(FIELD_SEPARATOR)];
}

function checkEnvironment(
  key: string,
  environment: string,
  environments: readonly string[],
): void {
  if (environments.includes(environment)) return;
  throw new Error(
    `${label(key)} names ${environment}, which is not one of terraform.environments (${environments.join(", ")}).`,
  );
}

// Bucket names are unique on the account, and every root uses one account.
function checkUniqueNames(buckets: readonly R2BucketSetting[]): void {
  const seen = new Map<string, string>();
  for (const bucket of buckets) {
    const entry = bucketKey(bucket.environment, bucket.name);
    const earlier = seen.get(bucket.name);
    if (earlier === entry) {
      throw new Error(`${label("r2Buckets")} lists ${entry} twice.`);
    }
    if (earlier !== undefined) {
      throw new Error(
        `${label("r2Buckets")} lists ${earlier} and ${entry}: bucket names are unique on the Cloudflare account, so each environment needs its own name.`,
      );
    }
    seen.set(bucket.name, entry);
  }
}

function parseBuckets(
  value: string,
  environments: readonly string[],
): R2BucketSetting[] {
  const buckets = split(value, VALUE_SEPARATOR).map((entry) => {
    const [environment = "", name = "", location, jurisdiction] =
      entry.split(FIELD_SEPARATOR);
    checkEnvironment("r2Buckets", environment, environments);
    return {
      environment,
      name,
      location: orUndefined(location),
      jurisdiction: orUndefined(jurisdiction),
    };
  });
  checkUniqueNames(buckets);
  return buckets;
}

function grouped<T>(
  key: string,
  entries: readonly string[],
  environments: readonly string[],
  read: (rest: readonly string[]) => T,
  count: number,
): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const entry of entries) {
    const [environment = "", bucket = "", ...rest] = fields(entry, count);
    checkEnvironment(key, environment, environments);
    const target = bucketKey(environment, bucket);
    out.set(target, [...(out.get(target) ?? []), read(rest)]);
  }
  return out;
}

function single<T>(
  key: string,
  lists: ReadonlyMap<string, T[]>,
): Map<string, T> {
  const out = new Map<string, T>();
  for (const [bucket, values] of lists) {
    const [value] = values;
    if (values.length > 1 || value === undefined) {
      throw new Error(`${label(key)} lists ${bucket} twice.`);
    }
    out.set(bucket, value);
  }
  return out;
}

function corsRule(rest: readonly string[]): R2CorsRule {
  const [methods = "", origins = ""] = rest;
  return {
    methods: split(methods, VALUE_SEPARATOR),
    origins: split(origins, VALUE_SEPARATOR),
  };
}

function lifecycleRule(rest: readonly string[]): R2LifecycleRule {
  const [prefix = "", days = ""] = rest;
  return { prefix, days: Number(days) };
}

function maxAge(rest: readonly string[]): number {
  const seconds = Number(rest[0]);
  if (seconds > R2_CORS_MAX_AGE_MAX) {
    throw new Error(
      `${label("r2CorsMaxAge")} takes at most ${R2_CORS_MAX_AGE_MAX} seconds, not ${seconds}.`,
    );
  }
  return seconds;
}

// Rule ids follow the prefix, so two prefixes that spell the same id clash.
function checkPrefixes(lifecycle: ReadonlyMap<string, R2LifecycleRule[]>) {
  for (const [bucket, rules] of lifecycle) {
    const ids = rules.map(lifecycleRuleId);
    const repeated = rules.find((_rule, i) => ids.indexOf(ids[i] ?? "") !== i);
    if (repeated !== undefined) {
      throw new Error(
        `${label("r2Lifecycle")} gives ${bucket} two rules for the prefix "${repeated.prefix}" (or prefixes that differ only in punctuation); keep one.`,
      );
    }
  }
}

// An option shapes rules: CORS headers and max age need CORS rules, an
// abort override needs lifecycle rules.
function checkRuleOptions(
  rules: ReadonlyMap<string, unknown>,
  ruleAnswer: string,
  options: Readonly<Record<string, ReadonlyMap<string, unknown>>>,
): void {
  for (const [key, values] of Object.entries(options)) {
    const ruleless = [...values.keys()].find((bucket) => !rules.has(bucket));
    if (ruleless !== undefined) {
      throw new Error(
        `${label(key)} names ${ruleless}, which terraform.${ruleAnswer} gives no rule; add its rules there.`,
      );
    }
  }
}

function abortDays(
  value: string,
  environments: readonly string[],
): R2BucketSettings["multipartAbortDays"] {
  const entries = split(value, VALUE_SEPARATOR);
  const bare = entries.filter((entry) => !entry.includes(FIELD_SEPARATOR));
  if (bare.length > 1) {
    throw new Error(
      `${label("r2MultipartAbortDays")} has more than one bare value.`,
    );
  }
  const overrides = grouped(
    "r2MultipartAbortDays",
    entries.filter((entry) => entry.includes(FIELD_SEPARATOR)),
    environments,
    ([days = ""]) => Number(days),
    FIELD_COUNTS.oneValue,
  );
  return {
    fallback: bare[0] === undefined ? R2_MULTIPART_ABORT_DAYS : Number(bare[0]),
    overrides: single("r2MultipartAbortDays", overrides),
  };
}

function headerList([value = ""]: readonly string[]): string[] {
  return split(value, VALUE_SEPARATOR);
}

// One value per bucket: a `;`-separated headers answer, or the max age.
function perBucket<T>(
  key: keyof R2BucketAnswers,
  entries: readonly string[],
  environments: readonly string[],
  read: (rest: readonly string[]) => T,
): Map<string, T> {
  const count = FIELD_COUNTS.oneValue;
  return single(key, grouped(key, entries, environments, read, count));
}

function rules(answers: R2BucketAnswers, environments: readonly string[]) {
  const ruleEntries = (value: string) => split(value, RULE_ENTRY_SEPARATOR);
  const listEntries = (value: string) => split(value, VALUE_SEPARATOR);
  return {
    cors: grouped(
      "r2Cors",
      ruleEntries(answers.r2Cors),
      environments,
      corsRule,
      FIELD_COUNTS.cors,
    ),
    corsHeaders: perBucket(
      "r2CorsHeaders",
      ruleEntries(answers.r2CorsHeaders),
      environments,
      headerList,
    ),
    corsExposeHeaders: perBucket(
      "r2CorsExposeHeaders",
      ruleEntries(answers.r2CorsExposeHeaders),
      environments,
      headerList,
    ),
    corsMaxAge: perBucket(
      "r2CorsMaxAge",
      listEntries(answers.r2CorsMaxAge),
      environments,
      maxAge,
    ),
    lifecycle: grouped(
      "r2Lifecycle",
      listEntries(answers.r2Lifecycle),
      environments,
      lifecycleRule,
      FIELD_COUNTS.lifecycle,
    ),
  };
}

export function parseR2Buckets(
  answers: R2BucketAnswers,
  environments: readonly string[],
): R2BucketSettings {
  const parsed = rules(answers, environments);
  checkPrefixes(parsed.lifecycle);
  checkRuleOptions(parsed.cors, "r2Cors", {
    r2CorsHeaders: parsed.corsHeaders,
    r2CorsExposeHeaders: parsed.corsExposeHeaders,
    r2CorsMaxAge: parsed.corsMaxAge,
  });
  const multipartAbortDays = abortDays(
    answers.r2MultipartAbortDays,
    environments,
  );
  checkRuleOptions(parsed.lifecycle, "r2Lifecycle", {
    r2MultipartAbortDays: multipartAbortDays.overrides,
  });
  return {
    buckets: parseBuckets(answers.r2Buckets, environments),
    ...parsed,
    multipartAbortDays,
  };
}

/** Every `<env>:<bucket>` some rule answer names. */
export function ruleTargets(settings: R2BucketSettings): string[] {
  return [
    ...new Set([
      ...settings.cors.keys(),
      ...settings.lifecycle.keys(),
      ...settings.multipartAbortDays.overrides.keys(),
    ]),
  ];
}

/** Whether a bucket has any rule, and so needs the bucket module with rule resources. */
export function hasRules(settings: R2BucketSettings, key: string): boolean {
  return settings.cors.has(key) || settings.lifecycle.has(key);
}
