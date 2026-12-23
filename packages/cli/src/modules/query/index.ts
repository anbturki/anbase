import { type Ctx, wrapLayoutWithProvider } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { externalSpecs, modulePackages } from "../external-packages";
import { CLIENT_DIR, CLIENT_LAYOUT } from "../paths";

const MODULE_VERSION = "0.1.0";

export const QUERY_EXTERNAL_PACKAGES = modulePackages([
  "@tanstack/react-query",
]);

const PROVIDER_PATH = `${CLIENT_DIR}/src/providers/query-provider.tsx`;

const QUERY_PROVIDER = `"use client";

import { getQueryClient } from "@anbase/query";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

export function QueryProvider({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={getQueryClient()}>
      {children}
    </QueryClientProvider>
  );
}
`;

const queryModule: BuiltInModule = {
  id: "query",
  name: "Data fetching on @anbase/query",
  description:
    "Adds @anbase/query and its @tanstack/react-query peer to apps/client with a QueryProvider over the SSR-safe getQueryClient() singleton, wired into app/layout.tsx. The unwrap adapter and hook factories stay a per-app composition choice.",
  category: "state",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "client"],
  defaultEnabled: true,

  async apply(ctx: Ctx) {
    const external = await externalSpecs(
      ctx,
      CLIENT_DIR,
      QUERY_EXTERNAL_PACKAGES,
    );
    await ctx.bunAdd(CLIENT_DIR, [anbaseSpec("@anbase/query"), ...external]);

    if (!(await ctx.exists(PROVIDER_PATH))) {
      await ctx.write(PROVIDER_PATH, QUERY_PROVIDER);
    }

    if (!(await ctx.exists(CLIENT_LAYOUT))) return;
    const source = await ctx.read(CLIENT_LAYOUT);
    const next = wrapLayoutWithProvider(
      source,
      `import { QueryProvider } from "@/providers/query-provider";`,
      "QueryProvider",
    );
    if (next !== source) {
      await ctx.write(CLIENT_LAYOUT, next, { overwrite: true });
    }
  },

  async revert(ctx: Ctx) {
    // The layout wrap stays: rewriting a file the user edits by regex is
    // riskier than the TS error the orphaned tag raises once the provider
    // file and the dependency are gone.
    await ctx.bunRemove(CLIENT_DIR, ["@anbase/query", "@tanstack/react-query"]);
    await ctx.deleteFile(PROVIDER_PATH);
  },
};

export default queryModule;
