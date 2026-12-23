import { modulePackages } from "../../modules/external-packages";

/** The external packages generated resource code imports, installed in the backend at these ranges. */
export const RESOURCE_EXTERNAL_PACKAGES = modulePackages([
  "drizzle-orm",
  "drizzle-zod",
  "elysia",
  "zod",
]);
