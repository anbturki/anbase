import type { WorkersTarget } from "./answers";
import {
  BACKEND_WORKERS_MODULE_ID,
  CLOUDFLARE_WORKERS_MODULE_ID,
} from "./module-id";

export const BACKEND_WORKERS_TARGET: WorkersTarget = {
  moduleId: BACKEND_WORKERS_MODULE_ID,
  nameSuffix: "backend",
  workersDev: false,
  previewUrls: false,
};

// No workers_dev/preview_urls defaults: OpenNext's template leaves both to
// wrangler, and an unset answer keeps it that way.
export const CLOUDFLARE_WORKERS_TARGET: WorkersTarget = {
  moduleId: CLOUDFLARE_WORKERS_MODULE_ID,
  nameSuffix: "client",
};
