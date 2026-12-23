import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { externalSpecs, modulePackages } from "../external-packages";
import { BACKEND_DIR, BACKEND_ROUTES_DIR, WEBHOOKS_MOUNT } from "../paths";
import { mountOnRoutesBarrel, mountRoutes } from "../routes-barrel";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  POLAR_ACCESS_TOKEN_ENV,
  POLAR_SERVER_ENV,
  POLAR_TASK_ENV,
  POLAR_WEBHOOK_SECRET_ENV,
} from "./env";
import { POLAR_ROUTE_FILE } from "./files";

const MODULE_VERSION = "0.1.0";

export const POLAR_EXTERNAL_PACKAGES = modulePackages(["@polar-sh/sdk"]);

const CLIENT_PATH = `${BACKEND_DIR}/src/lib/polar.ts`;
const ROUTES_PATH = `${BACKEND_ROUTES_DIR}/${POLAR_ROUTE_FILE.file}.ts`;

const POLAR_CLIENT = `import { Polar } from "@polar-sh/sdk";

let client: Polar | undefined;

export function getPolar(): Polar {
  if (client) return client;
  const accessToken = process.env.${POLAR_ACCESS_TOKEN_ENV};
  if (!accessToken) {
    throw new Error("${POLAR_ACCESS_TOKEN_ENV} is not set. See .env.example.");
  }
  const server = process.env.${POLAR_SERVER_ENV} === "production" ? "production" : "sandbox";
  client = new Polar({ accessToken, server });
  return client;
}
`;

// Secrets Polar issues from 8 September 2026 follow the Standard Webhooks
// spec (polar.sh/docs/integrate/webhooks/endpoints). validateEvent() in the
// stable SDK already verifies that scheme via the standardwebhooks package -
// no need for @polar-sh/elysia, whose own pinned SDK range predates it.
const POLAR_ROUTES = `import { validateEvent, WebhookVerificationError } from "@polar-sh/sdk/webhooks";
import { Elysia } from "elysia";

export const ${POLAR_ROUTE_FILE.exported} = new Elysia().post(
  "${WEBHOOKS_MOUNT}/polar",
  async ({ request, set }) => {
    const secret = process.env.${POLAR_WEBHOOK_SECRET_ENV};
    if (!secret) {
      set.status = 500;
      return { error: "${POLAR_WEBHOOK_SECRET_ENV} not configured" };
    }

    const payload = await request.text();
    const headers = Object.fromEntries(request.headers);

    let event: ReturnType<typeof validateEvent>;
    try {
      event = validateEvent(payload, headers, secret);
    } catch (err) {
      if (err instanceof WebhookVerificationError) {
        set.status = 403;
        return { error: \`signature verification failed: \${err.message}\` };
      }
      set.status = 400;
      return { error: \`invalid webhook payload: \${(err as Error).message}\` };
    }

    switch (event.type) {
      case "order.paid":
      case "subscription.created":
      case "subscription.updated":
      case "subscription.canceled":
      case "checkout.updated":
        console.log("[polar] webhook:", event.type);
        break;
      default:
        console.log("[polar] unhandled webhook:", event.type);
    }

    return { received: true };
  },
);
`;

/** Mounts the Polar webhook route on the backend's routes barrel; null when the barrel no longer has the generated chain. */
export function mountPolarRoutes(source: string): string | null {
  return mountRoutes(source, POLAR_ROUTE_FILE);
}

async function writeUnlessCustomised(
  ctx: Ctx,
  path: string,
  contents: string,
): Promise<void> {
  if (!(await ctx.exists(path))) {
    await ctx.write(path, contents);
    return;
  }
  if ((await ctx.read(path)) === contents) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.EDIT_KEPT,
    `${path} has local changes; leaving it untouched.`,
  );
}

const polarModule: BuiltInModule = {
  id: "polar",
  name: "Polar payments",
  description: `A lazy Polar client in apps/backend and a webhook route at ${WEBHOOKS_MOUNT}/polar verified with @polar-sh/sdk/webhooks's validateEvent (Standard Webhooks) - no @polar-sh/elysia, whose own SDK pin predates that scheme. Conflicts with stripe.`,
  category: "payments",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared", "backend"],
  conflicts: ["stripe"],
  defaultEnabled: false,
  taskEnv: () => POLAR_TASK_ENV,

  async apply(ctx: Ctx) {
    await ctx.bunAdd(
      BACKEND_DIR,
      await externalSpecs(ctx, BACKEND_DIR, POLAR_EXTERNAL_PACKAGES),
    );

    await writeUnlessCustomised(ctx, CLIENT_PATH, POLAR_CLIENT);
    await writeUnlessCustomised(ctx, ROUTES_PATH, POLAR_ROUTES);

    await mountOnRoutesBarrel(ctx, POLAR_ROUTE_FILE);

    await ctx.addEnv({
      [POLAR_ACCESS_TOKEN_ENV]: {
        description:
          "Polar organization access token (polar.sh/dashboard - Settings > General).",
        value: "",
      },
      [POLAR_WEBHOOK_SECRET_ENV]: {
        description:
          "Polar webhook signing secret (polar.sh/dashboard - Settings > Webhooks).",
        value: "",
      },
      [POLAR_SERVER_ENV]: {
        description: "Polar API environment - sandbox (default) or production.",
        value: "sandbox",
      },
    });
  },

  async revert(ctx: Ctx) {
    await ctx.bunRemove(BACKEND_DIR, ["@polar-sh/sdk"]);
    await ctx.deleteFile(CLIENT_PATH);
    await ctx.deleteFile(ROUTES_PATH);
    await ctx.removeEnv([
      POLAR_ACCESS_TOKEN_ENV,
      POLAR_WEBHOOK_SECRET_ENV,
      POLAR_SERVER_ENV,
    ]);
  },
};

export default polarModule;
