import { type Ctx, readPkg } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { externalSpecs, modulePackages } from "../external-packages";
import { API_URL_ENV, BACKEND_DIR, CLIENT_DIR, workspaceSpec } from "../paths";
import { localUrl, projectPorts } from "../ports";

const MODULE_VERSION = "0.1.1";

export const EDEN_EXTERNAL_PACKAGES = modulePackages(["@elysiajs/eden"]);

const API_CLIENT_PATH = `${CLIENT_DIR}/src/lib/api-client.ts`;

function apiClient(backendName: string, apiUrl: string): string {
  return `import { treaty } from "@elysiajs/eden";
import type { App } from "${backendName}";

const baseUrl = process.env.${API_URL_ENV} ?? "${apiUrl}";

export const api = treaty<App>(baseUrl);
`;
}

/**
 * The backend's directory is anbase's own convention (`BACKEND_DIR`); its
 * package name is the consumer's, and a retrofit onto an existing project
 * can bring any name at all. Reading it here - rather than composing
 * `${ctx.scope}/backend` - is what lets eden work on a backend package not
 * named `backend`.
 */
async function backendPackageName(ctx: Ctx): Promise<string> {
  const pkg = await readPkg(ctx.resolve(BACKEND_DIR, "package.json"));
  if (!pkg.name) {
    throw new Error(
      `${BACKEND_DIR}/package.json has no "name" field; eden needs it to install and import the backend's types.`,
    );
  }
  return pkg.name;
}

const edenModule: BuiltInModule = {
  id: "eden",
  name: "Eden Treaty client",
  description:
    "Types apps/client against the backend's own Elysia app: adds @elysiajs/eden plus a workspace dependency on the backend package, and a treaty<App> client that reads route types straight from source - no codegen, no OpenAPI step.",
  category: "frontend",
  version: MODULE_VERSION,
  requires: ["base", "backend", "client"],
  defaultEnabled: true,

  async apply(ctx: Ctx) {
    const backendName = await backendPackageName(ctx);

    // The backend package needs a resolvable entry before anything can
    // `import type { App }` from it; the backend module leaves package.json
    // entry-less because nothing depended on it until now.
    await ctx.patchPkg(BACKEND_DIR, (pkg) => {
      pkg.exports ??= { ".": "./src/index.ts" };
    });

    const external = await externalSpecs(
      ctx,
      CLIENT_DIR,
      EDEN_EXTERNAL_PACKAGES,
    );
    await ctx.bunAdd(CLIENT_DIR, [...external, workspaceSpec(backendName)]);

    if (!(await ctx.exists(API_CLIENT_PATH))) {
      await ctx.write(
        API_CLIENT_PATH,
        apiClient(backendName, localUrl(ctx, projectPorts(ctx).api)),
      );
    }
  },

  async revert(ctx: Ctx) {
    const backendName = await backendPackageName(ctx);
    await ctx.bunRemove(CLIENT_DIR, ["@elysiajs/eden", backendName]);
    await ctx.deleteFile(API_CLIENT_PATH);
  },
};

export default edenModule;
