import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { externalSpecs, modulePackages } from "../external-packages";
import {
  BACKEND_DIR,
  BACKEND_ROUTES_DIR,
  CLIENT_DIR,
  WEBHOOKS_MOUNT,
} from "../paths";
import { mountOnRoutesBarrel, mountRoutes } from "../routes-barrel";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  STRIPE_PUBLISHABLE_KEY_ENV,
  STRIPE_SECRET_KEY_ENV,
  STRIPE_TASK_ENV,
  STRIPE_WEBHOOK_SECRET_ENV,
} from "./env";
import { STRIPE_ROUTE_FILE } from "./files";

const MODULE_VERSION = "0.1.0";

export const STRIPE_EXTERNAL_PACKAGES = modulePackages([
  "stripe",
  "@stripe/stripe-js",
]);

const CLIENT_PATH = `${BACKEND_DIR}/src/lib/stripe.ts`;
const ROUTES_PATH = `${BACKEND_ROUTES_DIR}/${STRIPE_ROUTE_FILE.file}.ts`;

const STRIPE_CLIENT = `import Stripe from "stripe";

let client: Stripe | undefined;

export function getStripe(): Stripe {
  if (client) return client;
  const key = process.env.${STRIPE_SECRET_KEY_ENV};
  if (!key) {
    throw new Error("${STRIPE_SECRET_KEY_ENV} is not set. See .env.example.");
  }
  client = new Stripe(key);
  return client;
}
`;

// Stripe's Bun export condition resolves to a worker build whose sync
// computeHMACSignature() throws - constructEventAsync is the only form that
// works here (stripe-node/src/crypto/SubtleCryptoProvider.ts). request.text()
// is safe with no parse:'none': this route declares no `body` schema, so
// Elysia never pre-parses it (elysiajs.com/essential/life-cycle).
const STRIPE_ROUTES = `import { Elysia } from "elysia";
import type Stripe from "stripe";
import { getStripe } from "../lib/stripe";

export const ${STRIPE_ROUTE_FILE.exported} = new Elysia().post(
  "${WEBHOOKS_MOUNT}/stripe",
  async ({ request, set }) => {
    const signature = request.headers.get("stripe-signature");
    if (!signature) {
      set.status = 400;
      return { error: "missing stripe-signature header" };
    }

    const secret = process.env.${STRIPE_WEBHOOK_SECRET_ENV};
    if (!secret) {
      set.status = 500;
      return { error: "${STRIPE_WEBHOOK_SECRET_ENV} not configured" };
    }

    const payload = await request.text();
    let event: Stripe.Event;
    try {
      event = await getStripe().webhooks.constructEventAsync(
        payload,
        signature,
        secret,
      );
    } catch (err) {
      set.status = 400;
      return { error: \`signature verification failed: \${(err as Error).message}\` };
    }

    switch (event.type) {
      case "checkout.session.completed":
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "invoice.paid":
      case "invoice.payment_failed":
        console.log("[stripe] webhook:", event.type);
        break;
      default:
        console.log("[stripe] unhandled webhook:", event.type);
    }

    return { received: true };
  },
);
`;

/** Mounts the Stripe webhook route on the backend's routes barrel; null when the barrel no longer has the generated chain. */
export function mountStripeRoutes(source: string): string | null {
  return mountRoutes(source, STRIPE_ROUTE_FILE);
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

const stripeModule: BuiltInModule = {
  id: "stripe",
  name: "Stripe payments",
  description: `A lazy Stripe client in apps/backend and a webhook route at ${WEBHOOKS_MOUNT}/stripe verified with constructEventAsync (the sync form throws on Stripe's Bun build), plus @stripe/stripe-js in apps/client when one exists. Conflicts with polar.`,
  category: "payments",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared", "backend"],
  conflicts: ["polar"],
  defaultEnabled: false,
  taskEnv: () => STRIPE_TASK_ENV,

  async apply(ctx: Ctx) {
    await ctx.bunAdd(
      BACKEND_DIR,
      await externalSpecs(ctx, BACKEND_DIR, STRIPE_EXTERNAL_PACKAGES, [
        "stripe",
      ]),
    );
    if (await ctx.exists(`${CLIENT_DIR}/package.json`)) {
      await ctx.bunAdd(
        CLIENT_DIR,
        await externalSpecs(ctx, CLIENT_DIR, STRIPE_EXTERNAL_PACKAGES, [
          "@stripe/stripe-js",
        ]),
      );
    }

    await writeUnlessCustomised(ctx, CLIENT_PATH, STRIPE_CLIENT);
    await writeUnlessCustomised(ctx, ROUTES_PATH, STRIPE_ROUTES);

    await mountOnRoutesBarrel(ctx, STRIPE_ROUTE_FILE);

    await ctx.addEnv({
      [STRIPE_SECRET_KEY_ENV]: {
        description:
          "Stripe secret key (dashboard.stripe.com/apikeys). Use a test key locally.",
        value: "",
      },
      [STRIPE_WEBHOOK_SECRET_ENV]: {
        description:
          "Webhook signing secret from the Stripe dashboard (Webhooks > endpoint > Signing secret).",
        value: "",
      },
      [STRIPE_PUBLISHABLE_KEY_ENV]: {
        description:
          "Stripe publishable key (dashboard.stripe.com/apikeys). Safe to expose to the browser.",
        value: "",
      },
    });
  },

  async revert(ctx: Ctx) {
    await ctx.bunRemove(BACKEND_DIR, ["stripe"]);
    await ctx.bunRemove(CLIENT_DIR, ["@stripe/stripe-js"]);
    await ctx.deleteFile(CLIENT_PATH);
    await ctx.deleteFile(ROUTES_PATH);
    await ctx.removeEnv([
      STRIPE_SECRET_KEY_ENV,
      STRIPE_WEBHOOK_SECRET_ENV,
      STRIPE_PUBLISHABLE_KEY_ENV,
    ]);
  },
};

export default stripeModule;
