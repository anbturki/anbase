import { join } from "node:path";
import { addService, type Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { COMPOSE_DATA_DIR } from "../paths";
import { projectPorts, publishedPort } from "../ports";

const MODULE_VERSION = "0.3.0";

const COMPOSE_PATH = "compose.yaml";

function backendService(ctx: Ctx) {
  const { api } = projectPorts(ctx);
  return {
    build: {
      context: ".",
      dockerfile: "apps/backend/Dockerfile.dev",
      // Docker Desktop resolves this alias in build steps on its own; Linux
      // Engine needs the mapping for Dockerfile.dev to reach local Verdaccio.
      extra_hosts: ["host.docker.internal:host-gateway"],
    },
    restart: "unless-stopped",
    ports: [publishedPort(ctx, api, api)],
    env_file: ["./.env"],
    environment: {
      PORT: String(api),
    },
  };
}

async function appendGitignoreLine(ctx: Ctx, line: string): Promise<void> {
  const path = ".gitignore";
  if (!(await ctx.exists(path))) {
    await ctx.write(path, `${line}\n`);
    return;
  }
  const current = await ctx.read(path);
  if (current.split(/\r?\n/).includes(line)) return;
  const sep = current.endsWith("\n") ? "" : "\n";
  await ctx.write(path, `${current}${sep}${line}\n`, { overwrite: true });
}

const composeModule: BuiltInModule = {
  id: "compose",
  name: "Docker Compose (dev)",
  description: `Scaffolds a root compose.yaml with a backend service that builds from apps/backend/Dockerfile.dev. Adds \`${COMPOSE_DATA_DIR}/\` to .gitignore. Datastore services are contributed by the modules that own them (the db module adds postgres).`,
  category: "devops",
  version: MODULE_VERSION,
  requires: ["base", "backend"],
  defaultEnabled: true,

  async apply(ctx: Ctx) {
    // addService is idempotent at the SDK layer (skips if the service name
    // already exists), so re-running this module is a no-op when the user
    // hasn't deleted services.
    await addService(
      join(ctx.cwd, COMPOSE_PATH),
      "backend",
      backendService(ctx),
    );

    // Datastore modules mount their state under the data directory; that whole tree
    // is local-only, never committed.
    await appendGitignoreLine(ctx, `${COMPOSE_DATA_DIR}/`);
  },

  async revert(ctx: Ctx) {
    // Only the service we added. Other modules layer their own services onto
    // compose.yaml, so we never delete the whole file. The .gitignore
    // data-directory line is left alone (harmless without compose, and other
    // modules may have written under it).
    await ctx.removeComposeService("backend");
  },
};

export default composeModule;
