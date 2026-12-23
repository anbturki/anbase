import {
  type Ctx,
  createCtx,
  createLogger,
  recordModule,
} from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";

/** Renders the modules the auth module needs into `dir`, then auth with `answers`. */
export async function renderAuth(
  dir: string,
  answers: AuthAnswers,
  proxy = true,
  prepare: (ctx: Ctx) => void = () => undefined,
): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  await baseModule.apply(ctx, {});
  await anbaseModule.apply(ctx, {});
  await sharedModule.apply(ctx, {});
  await dbModule.apply(ctx, {});
  await backendModule.apply(ctx, {});
  await ctx.write("apps/client/package.json", '{ "name": "client" }\n');
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await clientModule.apply(ctx, { sameOriginApiProxy: proxy });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy: proxy,
  });
  prepare(ctx);
  await authModule.apply(ctx, answers);
  return ctx;
}
