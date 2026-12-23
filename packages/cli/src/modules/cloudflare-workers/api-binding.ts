import type { Ctx } from "@anbase/scaffold";
import { anbaseSpec } from "../../versions";
import { syncGeneratedFiles } from "../generated";
import { CLIENT_DIR, REVERSE_PROXY_PACKAGE } from "../paths";
import { type AnsweredPackage, removeIfUnused } from "../unused-package";
import {
  answeredApiBinding,
  apiFetchFiles,
  warnUnboundApiService,
} from "./api-fetch";

/** The reverse-proxy package `api-fetch.ts` imports while `apiBinding` is set. */
export const REVERSE_PROXY: AnsweredPackage = {
  workspace: CLIENT_DIR,
  name: REVERSE_PROXY_PACKAGE,
  installs: (answers) => answeredApiBinding(answers) !== undefined,
};

export async function installApiBinding(
  ctx: Ctx,
  apiBinding: string | undefined,
): Promise<void> {
  if (apiBinding === undefined) return;
  await ctx.bunAdd(CLIENT_DIR, [anbaseSpec(REVERSE_PROXY_PACKAGE)]);
}

/**
 * Writes `api-fetch.ts` for the binding, deletes the one the recorded binding
 * generated while unedited, and uninstalls the package once it is dropped.
 */
export async function syncApiBinding(
  ctx: Ctx,
  apiBinding: string | undefined,
  recordedApiBinding: string | undefined,
): Promise<void> {
  await syncGeneratedFiles(
    ctx,
    apiFetchFiles(apiBinding),
    apiFetchFiles(recordedApiBinding),
  );
  const dropped = recordedApiBinding !== undefined && apiBinding === undefined;
  if (dropped) await removeIfUnused(ctx, CLIENT_DIR, REVERSE_PROXY_PACKAGE);
  await warnUnboundApiService(ctx, apiBinding);
}

export async function revertApiBinding(
  ctx: Ctx,
  apiBinding: string | undefined,
): Promise<void> {
  await syncGeneratedFiles(ctx, new Map(), apiFetchFiles(apiBinding));
  if (apiBinding !== undefined) {
    await removeIfUnused(ctx, CLIENT_DIR, REVERSE_PROXY_PACKAGE);
  }
}
