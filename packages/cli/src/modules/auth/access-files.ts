import type { Ctx } from "@anbase/scaffold";
import { anbaseSpec } from "../../versions";
import { BACKEND_DIR } from "../paths";
import {
  checkInviteMethods,
  resolveAdmin,
  resolveSentLinkTransport,
  resolveSignUp,
} from "./access-answers";
import {
  ADMIN_GUARD_PATH,
  ADMIN_PROMOTION_PATH,
  AUTH_ADMIN_PATH,
  adminGuardSource,
  adminPromotionSource,
  authAdminSource,
  MAKE_ADMIN_PATH,
  MAKE_ADMIN_SCRIPT,
  makeAdminSource,
} from "./admin";
import type { OrganizationPlan } from "./answers";
import {
  AUTH_CLIENT_EXTENSION_PATH,
  AUTH_EXTENSION_PATH,
  authClientExtensionSeed,
  authClientExtensionSource,
  authExtensionSeed,
  authExtensionSource,
  backendExtensionPath,
  checkExtensionPaths,
  clientExtensionPath,
  resolveAuthExtensions,
} from "./extension-files";
import { resolveMcpOAuth } from "./mcp-oauth-plan";
import { enabledMethods } from "./methods";
import type { AuthAnswers } from "./module-answers";
import {
  AUTH_SERVER_TRUST_PATH,
  AUTH_SIGN_UP_PATH,
  writeSignUpFiles,
} from "./sign-up-files";

const ERRORS_PACKAGE = "@anbase/errors";

export type WriteOnce = (
  ctx: Ctx,
  path: string,
  contents: string,
) => Promise<void>;

export interface AccessFilesInput {
  readonly answers: AuthAnswers;
  readonly organizations: OrganizationPlan | null;
  readonly writeOnce: WriteOnce;
}

/** The typed extension files anbase owns, and the project-owned ones they read, seeded once. */
async function writeExtensionFiles(
  ctx: Ctx,
  input: AccessFilesInput,
): Promise<void> {
  const { backend, client } = resolveAuthExtensions(input.answers);
  const organizations = input.organizations !== null;
  const owned = { overwrite: true };
  await ctx.write(
    AUTH_EXTENSION_PATH,
    authExtensionSource(backend, {
      organizations,
      clientMetadataDocuments:
        resolveMcpOAuth(input.answers)?.clientMetadataDocuments === true,
    }),
    owned,
  );
  await ctx.write(
    AUTH_CLIENT_EXTENSION_PATH,
    authClientExtensionSource(client),
    owned,
  );
  if (backend) {
    await ctx.seed(backendExtensionPath(backend), authExtensionSeed(backend));
  }
  if (client) {
    await ctx.seed(
      clientExtensionPath(client),
      authClientExtensionSeed(client),
    );
  }
}

function isScripts(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function addMakeAdminScript(ctx: Ctx): Promise<void> {
  await ctx.patchPkg(BACKEND_DIR, (pkg) => {
    const scripts = isScripts(pkg.scripts) ? pkg.scripts : {};
    if (scripts[MAKE_ADMIN_SCRIPT.name] !== undefined) return;
    pkg.scripts = {
      ...scripts,
      [MAKE_ADMIN_SCRIPT.name]: MAKE_ADMIN_SCRIPT.command,
    };
  });
}

async function writeAdminFiles(
  ctx: Ctx,
  input: AccessFilesInput,
): Promise<void> {
  if (!resolveAdmin(input.answers)) return;
  await ctx.bunAdd(BACKEND_DIR, [anbaseSpec(ERRORS_PACKAGE)]);
  await input.writeOnce(ctx, AUTH_ADMIN_PATH, authAdminSource());
  await input.writeOnce(ctx, ADMIN_GUARD_PATH, adminGuardSource());
  await ctx.write(ADMIN_PROMOTION_PATH, adminPromotionSource(), {
    overwrite: true,
  });
  await input.writeOnce(ctx, MAKE_ADMIN_PATH, makeAdminSource());
  await addMakeAdminScript(ctx);
}

/** Throws on a bad answer or a taken file name, so apply refuses before it writes anything. */
export async function checkAccessAnswers(
  ctx: Ctx,
  answers: AuthAnswers,
): Promise<void> {
  resolveSignUp(answers);
  checkInviteMethods(answers, enabledMethods(answers));
  resolveSentLinkTransport(answers, ctx);
  await checkExtensionPaths(ctx, resolveAuthExtensions(answers));
}

export async function writeAccessFiles(
  ctx: Ctx,
  input: AccessFilesInput,
): Promise<void> {
  await writeExtensionFiles(ctx, input);
  await writeSignUpFiles(ctx, input);
  await writeAdminFiles(ctx, input);
}

async function removeMakeAdminScript(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(`${BACKEND_DIR}/package.json`))) return;
  await ctx.patchPkg(BACKEND_DIR, (pkg) => {
    if (!isScripts(pkg.scripts)) return;
    if (pkg.scripts[MAKE_ADMIN_SCRIPT.name] === MAKE_ADMIN_SCRIPT.command) {
      delete pkg.scripts[MAKE_ADMIN_SCRIPT.name];
    }
  });
}

export async function removeAccessFiles(
  ctx: Ctx,
  answers: AuthAnswers,
): Promise<void> {
  const { backend, client } = resolveAuthExtensions(answers);
  for (const path of [
    AUTH_EXTENSION_PATH,
    AUTH_CLIENT_EXTENSION_PATH,
    AUTH_SIGN_UP_PATH,
    AUTH_SERVER_TRUST_PATH,
    AUTH_ADMIN_PATH,
    ADMIN_GUARD_PATH,
    ADMIN_PROMOTION_PATH,
    MAKE_ADMIN_PATH,
  ]) {
    await ctx.deleteFile(path);
  }
  if (backend) await ctx.deleteFile(backendExtensionPath(backend));
  if (client) await ctx.deleteFile(clientExtensionPath(client));
  await removeMakeAdminScript(ctx);
}
