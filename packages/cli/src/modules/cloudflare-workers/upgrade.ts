import type { ModuleUpgrade } from "@anbase/scaffold";
import { uninstallDropped } from "../unused-package";
import { REVERSE_PROXY } from "./api-binding";

/** Uninstalls what a dropped `apiBinding` installed. */
export const CLOUDFLARE_WORKERS_UPGRADE: ModuleUpgrade = uninstallDropped([
  REVERSE_PROXY,
]);
