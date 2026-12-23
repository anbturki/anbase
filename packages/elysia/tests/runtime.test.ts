import { describe, expect, test } from "bun:test";
import type { Elysia } from "elysia";
import { createElysiaApp, toNextRouteHandlers } from "../src/index";

const buildPingRoute = (app: Elysia) => app.get("/ping", () => "pong");

describe("createElysiaApp", () => {
  test("the bun runtime serves the same routes as the cloudflare-worker runtime", async () => {
    const bun = createElysiaApp("bun", buildPingRoute);
    const cloudflareWorker = createElysiaApp(
      "cloudflare-worker",
      buildPingRoute,
    );

    const bunResponse = await bun.app.handle(
      new Request("http://localhost/ping"),
    );
    const cloudflareResponse = await cloudflareWorker.fetch(
      new Request("http://localhost/ping"),
    );

    expect(await bunResponse.text()).toBe("pong");
    expect(await cloudflareResponse.text()).toBe("pong");
  });

  test("the bun runtime exposes a serve function that binds a real port", async () => {
    const { app, serve } = createElysiaApp("bun", buildPingRoute);

    serve(0);
    try {
      const port = app.server?.port;
      expect(port).toBeTruthy();
      const response = await fetch(`http://localhost:${port}/ping`);
      expect(await response.text()).toBe("pong");
    } finally {
      await app.stop();
    }
  });

  test("the cloudflare-worker runtime exposes app and fetch, not serve", () => {
    const cloudflareWorker = createElysiaApp(
      "cloudflare-worker",
      buildPingRoute,
    );

    expect(Object.keys(cloudflareWorker).sort()).toEqual(["app", "fetch"]);
  });

  test("the cloudflare-worker runtime builds eagerly, once, not per request", async () => {
    let buildCount = 0;
    const cloudflareWorker = createElysiaApp("cloudflare-worker", (app) => {
      buildCount += 1;
      return buildPingRoute(app);
    });

    // Eager, not deferred to first request: Workers forbids eval/new
    // Function while handling a request, and Elysia's own .compile() needs
    // both - so building must happen at module ("global") scope instead,
    // where compatibility_date >= 2025-06-01 allows it. See
    // adapters/cloudflare-worker.ts for the fuller rationale.
    expect(buildCount).toBe(1);

    await cloudflareWorker.fetch(new Request("http://localhost/ping"));
    await cloudflareWorker.fetch(new Request("http://localhost/ping"));

    expect(buildCount).toBe(1);
  });
});

describe("toNextRouteHandlers", () => {
  test("every verb export routes through the same app", async () => {
    const { app } = createElysiaApp("bun", buildPingRoute);
    const handlers = toNextRouteHandlers(app);

    expect(Object.keys(handlers).sort()).toEqual(
      ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"].sort(),
    );

    const response = await handlers.GET(new Request("http://localhost/ping"));
    expect(await response.text()).toBe("pong");
  });
});
