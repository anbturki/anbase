import type { Ctx, SiblingEvent } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { upgradeApplyLine } from "../answer-flag";
import { refreshStartupChecks } from "../backend/entry";
import { externalSpecs, modulePackages } from "../external-packages";
import { replaceGenerated } from "../generated";
import { BACKEND_DIR, BACKEND_ENTRY } from "../paths";
import {
  CHECK_AT_STARTUP_ANSWER,
  CHECK_AT_STARTUP_DEFAULT,
  type StartupCheck,
  storageStartupChecks,
  wiredStartupChecks,
} from "../startup-checks";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { BACKEND_WORKERS_MODULE_ID } from "../workers";
import {
  ASSERT_STORAGE_CONFIGURED,
  STORAGE_ENV,
  STORAGE_KEYS,
  STORAGE_TASK_ENV,
  storageClient,
} from "./sources";
import {
  checkR2Answers,
  directUploadsAnswerSpecs,
  dropReleasedBucket,
  GENERATED_CLIENTS,
  r2AnswerSpecs,
  STORAGE_MODULE_ID,
  STORAGE_PATH,
  storageClientOptions,
  unwireWorker,
  wireWorker,
} from "./worker";

const MODULE_VERSION = "0.4.1";

export const STORAGE_EXTERNAL_PACKAGES = modulePackages(["zod"]);

export interface StorageAnswers extends Record<string, unknown> {
  r2Binding?: string;
  r2Buckets?: string;
  r2Jurisdiction?: string;
  directUploads?: boolean;
  [CHECK_AT_STARTUP_ANSWER]?: boolean;
}

const STARTUP_ANSWER_SPECS: AnswerSpecs = {
  [CHECK_AT_STARTUP_ANSWER]: {
    kind: "boolean",
    description: `The Bun entry (${BACKEND_ENTRY}) calls ${ASSERT_STORAGE_CONFIGURED}() before it serves, so a missing S3 setting fails at startup; storage.ts itself reads them only on first use, so tests and tools import it without them. false leaves the entry alone (default: ${CHECK_AT_STARTUP_DEFAULT}).`,
    default: CHECK_AT_STARTUP_DEFAULT,
  },
};

async function wireStartupChecks(
  ctx: Ctx,
  requested: readonly StartupCheck[],
): Promise<void> {
  const wired = await wiredStartupChecks(ctx, requested);
  if (wired.length < requested.length) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `${STORAGE_PATH} does not export ${ASSERT_STORAGE_CONFIGURED}, so the backend entry was left without the startup check; run ${upgradeApplyLine(STORAGE_MODULE_ID)} to update it.`,
      `Run ${upgradeApplyLine(STORAGE_MODULE_ID)} to update it.`,
    );
  }
  await refreshStartupChecks(ctx, wired);
}

function recordedAnswers(ctx: Ctx): Readonly<Record<string, unknown>> {
  return ctx.manifest.modules.storage?.answers ?? {};
}

const storageModule: BuiltInModule<StorageAnswers> = {
  id: "storage",
  name: "Object storage on @anbase/storage",
  description:
    "S3-compatible object storage in apps/backend over @anbase/storage - byte-range fetch, put, remove and presigned GET against AWS, R2, MinIO or Tigris. Runs on Bun's built-in S3 client, so no AWS SDK is installed. With backend-workers, a Worker request uses its R2 binding (one existing bucket per environment, from r2Buckets, in r2Jurisdiction when set) and the Bun entry keeps S3. With directUploads, uploads() presigns PUTs and multipart parts so browsers upload files of any size straight to the bucket; the bucket needs a CORS rule for them, which the terraform module writes from its r2Cors answers.",
  category: "storage",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared", "backend"],
  observes: [BACKEND_WORKERS_MODULE_ID],
  defaultEnabled: false,
  taskEnv: () => STORAGE_TASK_ENV,
  answerSpecs: {
    ...r2AnswerSpecs,
    ...directUploadsAnswerSpecs,
    ...STARTUP_ANSWER_SPECS,
  },

  async apply(ctx: Ctx, answers: StorageAnswers) {
    checkR2Answers(ctx, answers);
    const client = storageClient(storageClientOptions(answers));
    const checks = storageStartupChecks(answers);
    await dropReleasedBucket(ctx, recordedAnswers(ctx), answers);
    await ctx.bunAdd(BACKEND_DIR, [
      anbaseSpec("@anbase/storage"),
      anbaseSpec("@anbase/env"),
      ...(await externalSpecs(ctx, BACKEND_DIR, STORAGE_EXTERNAL_PACKAGES)),
    ]);

    // An existing file follows the answers only while still as generated;
    // with backend-workers, its hook then switches it to the Worker client.
    if (await ctx.exists(STORAGE_PATH)) {
      await replaceGenerated(ctx, STORAGE_PATH, GENERATED_CLIENTS, client);
    } else {
      await ctx.write(STORAGE_PATH, client);
    }

    await ctx.addEnv(STORAGE_ENV);
    await wireStartupChecks(ctx, checks);
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === BACKEND_WORKERS_MODULE_ID) {
      await wireWorker(ctx, recordedAnswers(ctx));
    }
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === BACKEND_WORKERS_MODULE_ID) {
      await unwireWorker(ctx, recordedAnswers(ctx));
    }
  },

  async revert(ctx: Ctx, answers: StorageAnswers) {
    await dropReleasedBucket(ctx, answers);
    await ctx.bunRemove(BACKEND_DIR, ["@anbase/storage"]);
    await refreshStartupChecks(ctx, []);
    await ctx.deleteFile(STORAGE_PATH);
    await ctx.removeEnv(STORAGE_KEYS);
  },
};

export default storageModule;
