import {
  type Ctx,
  MODULE_CHANGE_KIND,
  type SiblingEvent,
} from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { BIOME_MODULE_ID } from "../biome";
import { externalSpecs, modulePackages } from "../external-packages";
import { CLIENT_DIR, OPENNEXT_PACKAGE } from "../paths";
import {
  CLOUDFLARE_WORKERS_MODULE_ID,
  resolveObservability,
  resolveWorkerSettings,
  WRANGLER_EXTERNAL_PACKAGES,
  WRANGLER_PACKAGE,
} from "../workers";
import { CLOUDFLARE_WORKERS_TARGET } from "../workers/targets";
import {
  CLOUDFLARE_WORKERS_ANSWER_SPECS,
  type CloudflareWorkersAnswers,
  DEFAULT_IMAGES,
} from "./answers";
import {
  installApiBinding,
  revertApiBinding,
  syncApiBinding,
} from "./api-binding";
import { answeredApiBinding } from "./api-fetch";
import { appendClientFiles, warnOnUnsupportedNext } from "./client-files";
import { OPEN_NEXT_CONFIG, WRANGLER_CONFIG } from "./files";
import { removeClientScripts, syncClientScripts } from "./release-scripts";
import { resolveClientServices } from "./services";
import { writeOpenNextConfig, writeWranglerConfig } from "./template";
import {
  clientTypesPath,
  DEFAULT_CLIENT_TYPES_PATH,
  ignoreTypes,
  unignoreTypes,
} from "./types-path";
import { CLOUDFLARE_WORKERS_UPGRADE } from "./upgrade";

export type { CloudflareWorkersAnswers } from "./answers";

const MODULE_VERSION = "0.7.2";
const BIOME_IGNORE_VERSION = "0.7.1";

export const CLOUDFLARE_WORKERS_EXTERNAL_PACKAGES = modulePackages([
  OPENNEXT_PACKAGE,
]);

const MODULE_ID = CLOUDFLARE_WORKERS_MODULE_ID;

const TARGET = CLOUDFLARE_WORKERS_TARGET;

const DEFAULT_TYPES_ENTRY = `${CLIENT_DIR}/${DEFAULT_CLIENT_TYPES_PATH}`;

const cloudflareWorkersModule: BuiltInModule<CloudflareWorkersAnswers> = {
  id: MODULE_ID,
  name: "Next.js on Cloudflare Workers (OpenNext)",
  description:
    "Deploys apps/client to Cloudflare Workers through @opennextjs/cloudflare: wrangler.jsonc and open-next.config.ts from the package's own templates, preview/cf-typegen scripts plus deploy/upload (or a build-only script, for IaC-owned Workers), an optional billed IMAGES binding, the dev-mode hook in next.config.ts, static-asset cache headers and ignores. The Worker name, wrangler environments (each repeating the bindings environments do not inherit, with deploy/upload split into <script>:<env> scripts), workers_dev, preview_urls and Workers Logs (on or off, with an optional sampling rate per environment) and service bindings to other Workers (with an optional apiFetch helper that reaches the API through one) are answers. Never runs `opennextjs-cloudflare migrate`, which creates a live R2 bucket or opens a Cloudflare login; R2 incremental cache is left off until the project creates a bucket itself.",
  category: "devops",
  version: MODULE_VERSION,
  requires: ["client"],
  observes: [BIOME_MODULE_ID],
  changes: [
    {
      kind: MODULE_CHANGE_KIND.note,
      version: BIOME_IGNORE_VERSION,
      summary: `biome skips ${DEFAULT_TYPES_ENTRY}, the types cf-typegen writes`,
      steps: [
        `With biome, add "!${DEFAULT_TYPES_ENTRY}" to files.includes in biome.json`,
      ],
    },
  ],
  defaultEnabled: false,
  answerSpecs: CLOUDFLARE_WORKERS_ANSWER_SPECS,

  async apply(ctx: Ctx, answers: CloudflareWorkersAnswers) {
    const settings = resolveWorkerSettings(TARGET, ctx.appName, answers);
    const observability = resolveObservability(
      MODULE_ID,
      answers,
      settings.environments,
    );
    const clientServices = resolveClientServices(
      MODULE_ID,
      answers,
      settings.environments,
    );
    await ctx.bunAdd(
      CLIENT_DIR,
      await externalSpecs(
        ctx,
        CLIENT_DIR,
        CLOUDFLARE_WORKERS_EXTERNAL_PACKAGES,
      ),
    );
    await installApiBinding(ctx, clientServices.apiBinding);
    await ctx.bunAddDev(
      CLIENT_DIR,
      await externalSpecs(ctx, CLIENT_DIR, WRANGLER_EXTERNAL_PACKAGES),
    );
    await warnOnUnsupportedNext(ctx);

    await writeWranglerConfig(ctx, answers.images ?? DEFAULT_IMAGES, {
      settings,
      observability,
      clientServices,
    });
    await writeOpenNextConfig(ctx);
    const recorded = ctx.manifest.modules[MODULE_ID]?.answers;
    await syncApiBinding(
      ctx,
      clientServices.apiBinding,
      answeredApiBinding(recorded ?? {}),
    );
    await appendClientFiles(ctx);
    const typesPath = clientTypesPath(answers);
    const recordedTypes = recorded && clientTypesPath(recorded);
    await ignoreTypes(ctx, typesPath, recordedTypes);
    await syncClientScripts(ctx, {
      answers,
      settings,
      typesPath,
      recordedTypes,
    });
  },

  async revert(ctx: Ctx, answers: CloudflareWorkersAnswers) {
    await ctx.bunRemove(CLIENT_DIR, [OPENNEXT_PACKAGE, WRANGLER_PACKAGE]);
    await ctx.deleteFile(WRANGLER_CONFIG);
    await ctx.deleteFile(OPEN_NEXT_CONFIG);
    const typesPath = clientTypesPath(answers);
    await unignoreTypes(ctx, typesPath);
    await revertApiBinding(ctx, answeredApiBinding(answers));
    await removeClientScripts(ctx, answers, typesPath);
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id !== BIOME_MODULE_ID) return;
    const recorded = ctx.manifest.modules[MODULE_ID]?.answers ?? {};
    await ignoreTypes(ctx, clientTypesPath(recorded), undefined);
  },

  upgrade: CLOUDFLARE_WORKERS_UPGRADE,
};

export default cloudflareWorkersModule;
