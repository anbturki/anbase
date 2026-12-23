import type { BuiltInModuleId } from "../../module-ids";

/** The module the backend Worker belongs to; db, storage and backend observe it. */
export const BACKEND_WORKERS_MODULE_ID =
  "backend-workers" as const satisfies BuiltInModuleId;

/** The module the Next.js client's Worker belongs to. */
export const CLOUDFLARE_WORKERS_MODULE_ID =
  "cloudflare-workers" as const satisfies BuiltInModuleId;
