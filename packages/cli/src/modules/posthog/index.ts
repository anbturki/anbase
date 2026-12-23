import { type Ctx, wrapLayoutWithProvider } from "@anbase/scaffold";
import type { BuiltInModule, BuiltInModuleId } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { externalSpecs, modulePackages } from "../external-packages";
import { BACKEND_DIR, CLIENT_DIR, CLIENT_LAYOUT } from "../paths";
import {
  POSTHOG_ANSWER_SPECS,
  POSTHOG_INIT_LOCATION,
  type PosthogAnswers,
  type PosthogSettings,
  resolvePosthogSettings,
} from "./answers";
import { POSTHOG_CHANGES } from "./changes";
import {
  CLIENT_INIT_FILE,
  clientInitSource,
  INSTRUMENTATION_IMPORT,
  POSTHOG_ENV,
  providerSource,
  serverSource,
} from "./templates";

const MODULE_VERSION = "0.2.0";

export const POSTHOG_EXTERNAL_PACKAGES = modulePackages([
  "posthog-js",
  "posthog-node",
  "zod",
]);

const PROVIDER_PATH = `${CLIENT_DIR}/src/providers/posthog-provider.tsx`;
const CLIENT_INIT_PATH = `${CLIENT_DIR}/src/lib/${CLIENT_INIT_FILE}.ts`;
const INSTRUMENTATION_PATH = `${CLIENT_DIR}/src/instrumentation-client.ts`;
const SERVER_PATH = `${BACKEND_DIR}/src/lib/posthog.ts`;

function serverEnv(settings: PosthogSettings) {
  return {
    [POSTHOG_ENV.serverKey]: {
      description: "PostHog project API key for server-side capture",
      value: "",
    },
    [POSTHOG_ENV.serverHost]: {
      description: "PostHog ingestion host",
      value: settings.apiHost,
    },
  };
}

const CLIENT_ENV_KEYS = [POSTHOG_ENV.browserKey, POSTHOG_ENV.browserHost];
const SERVER_ENV_KEYS = [POSTHOG_ENV.serverKey, POSTHOG_ENV.serverHost];
const POSTHOG_MODULE_ID = "posthog" as const satisfies BuiltInModuleId;

function recordedSettings(ctx: Ctx): PosthogSettings {
  return resolvePosthogSettings(
    ctx.manifest.modules[POSTHOG_MODULE_ID]?.answers ?? {},
  );
}

async function wireBackend(ctx: Ctx, settings: PosthogSettings): Promise<void> {
  if (!(await ctx.exists(`${BACKEND_DIR}/package.json`))) return;
  const external = await externalSpecs(
    ctx,
    BACKEND_DIR,
    POSTHOG_EXTERNAL_PACKAGES,
    ["posthog-node", "zod"],
  );
  await ctx.bunAdd(BACKEND_DIR, [anbaseSpec("@anbase/env"), ...external]);
  if (!(await ctx.exists(SERVER_PATH))) {
    await ctx.write(SERVER_PATH, serverSource(settings));
  }
  await ctx.addEnv(serverEnv(settings));
}

async function unwireBackend(ctx: Ctx): Promise<void> {
  await ctx.bunRemove(BACKEND_DIR, ["posthog-node"]);
  await ctx.deleteFile(SERVER_PATH);
  await ctx.removeEnv(SERVER_ENV_KEYS);
}

async function writeIfAbsent(
  ctx: Ctx,
  path: string,
  content: string,
): Promise<void> {
  if (!(await ctx.exists(path))) await ctx.write(path, content);
}

// Next loads exactly one src/instrumentation-client.ts, which the project
// may already use (error tracking, polyfills), so posthog joins it as one
// import line instead of owning the file.
async function addInstrumentationImport(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(INSTRUMENTATION_PATH))) {
    await ctx.write(INSTRUMENTATION_PATH, `${INSTRUMENTATION_IMPORT}\n`);
    return;
  }
  const source = await ctx.read(INSTRUMENTATION_PATH);
  if (source.split("\n").includes(INSTRUMENTATION_IMPORT)) return;
  await ctx.write(
    INSTRUMENTATION_PATH,
    `${INSTRUMENTATION_IMPORT}\n${source}`,
    {
      overwrite: true,
    },
  );
}

async function removeInstrumentationImport(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(INSTRUMENTATION_PATH))) return;
  const source = await ctx.read(INSTRUMENTATION_PATH);
  const rest = source
    .split("\n")
    .filter((line) => line !== INSTRUMENTATION_IMPORT)
    .join("\n");
  if (rest === source) return;
  if (rest.trim() === "") {
    await ctx.deleteFile(INSTRUMENTATION_PATH);
    return;
  }
  await ctx.write(INSTRUMENTATION_PATH, rest.replace(/^\n+/, ""), {
    overwrite: true,
  });
}

async function wrapLayout(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(CLIENT_LAYOUT))) return;
  const source = await ctx.read(CLIENT_LAYOUT);
  const next = wrapLayoutWithProvider(
    source,
    `import { PostHogProvider } from "@/providers/posthog-provider";`,
    "PostHogProvider",
  );
  if (next !== source) {
    await ctx.write(CLIENT_LAYOUT, next, { overwrite: true });
  }
}

const posthogModule: BuiltInModule<PosthogAnswers> = {
  id: POSTHOG_MODULE_ID,
  name: "PostHog analytics",
  description:
    "posthog-js in apps/client, started from src/instrumentation-client.ts before the app is interactive, with a provider wired into the layout, and - when a backend is present - a posthog-node client that returns null while unconfigured so analytics can never fail a request.",
  category: "analytics",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "client"],
  observes: ["backend"],
  defaultEnabled: false,
  answerSpecs: POSTHOG_ANSWER_SPECS,
  changes: POSTHOG_CHANGES,

  async apply(ctx: Ctx, answers: PosthogAnswers) {
    const settings = resolvePosthogSettings(answers);
    await ctx.bunAdd(
      CLIENT_DIR,
      await externalSpecs(ctx, CLIENT_DIR, POSTHOG_EXTERNAL_PACKAGES, [
        "posthog-js",
      ]),
    );
    await writeIfAbsent(ctx, CLIENT_INIT_PATH, clientInitSource(settings));
    await writeIfAbsent(ctx, PROVIDER_PATH, providerSource(settings));
    if (settings.initLocation === POSTHOG_INIT_LOCATION.instrumentationClient) {
      await addInstrumentationImport(ctx);
    }
    await ctx.addEnv({
      [POSTHOG_ENV.browserKey]: {
        description: "PostHog project API key exposed to the browser",
        value: "",
      },
      [POSTHOG_ENV.browserHost]: {
        description: "PostHog ingestion host",
        value: settings.apiHost,
      },
    });
    await wireBackend(ctx, settings);
    await wrapLayout(ctx);
  },

  async revert(ctx: Ctx) {
    await ctx.bunRemove(CLIENT_DIR, ["posthog-js"]);
    await removeInstrumentationImport(ctx);
    await ctx.deleteFile(CLIENT_INIT_PATH);
    await ctx.deleteFile(PROVIDER_PATH);
    await ctx.removeEnv(CLIENT_ENV_KEYS);
    await unwireBackend(ctx);
  },

  async onSiblingApplied(ctx: Ctx) {
    await wireBackend(ctx, recordedSettings(ctx));
  },

  async onSiblingReverted(ctx: Ctx) {
    await unwireBackend(ctx);
  },
};

export default posthogModule;
