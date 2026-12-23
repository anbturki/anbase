import { type AnyElysia, Elysia } from "elysia";
import { serveBun } from "./adapters/bun";
import {
  type CloudflareWorkerApp,
  type CloudflareWorkerOptions,
  createCloudflareWorkerApp,
} from "./adapters/cloudflare-worker";

export const ELYSIA_RUNTIMES = ["bun", "cloudflare-worker"] as const;
export type ElysiaRuntime = (typeof ELYSIA_RUNTIMES)[number];

export type BunElysiaApp<App extends AnyElysia> = {
  app: App;
  serve: (port: number) => App;
};

export function createElysiaApp<App extends AnyElysia>(
  runtime: "bun",
  build: (app: Elysia) => App,
): BunElysiaApp<App>;
export function createElysiaApp<App extends AnyElysia>(
  runtime: "cloudflare-worker",
  build: (app: Elysia) => App,
  options?: CloudflareWorkerOptions,
): CloudflareWorkerApp<App>;
export function createElysiaApp<App extends AnyElysia>(
  runtime: ElysiaRuntime,
  build: (app: Elysia) => App,
  options?: CloudflareWorkerOptions,
): BunElysiaApp<App> | CloudflareWorkerApp<App> {
  if (runtime === "cloudflare-worker") {
    return createCloudflareWorkerApp(build, options);
  }

  const app = build(new Elysia());
  return { app, serve: (port: number) => serveBun(app, port) };
}
