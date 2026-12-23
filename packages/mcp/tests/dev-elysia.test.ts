import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { devTools } from "../src/dev";
import {
  createDevMcpElysia,
  DEV_MCP_REMOTE_REFUSED_CODE,
  DEV_PROXY_HEADERS,
  type DevMcpElysiaOptions,
  isLocalClient,
  isLoopbackAddress,
} from "../src/dev-elysia";
import { createMcpEndpoint } from "../src/http";
import { capturingLogger, httpClient } from "./endpoint-support";

const BASE = "http://localhost";
const ENDPOINT = `${BASE}/dev-mcp`;

/** The shape a generated backend has: request id and error plugins on the app, every route in a barrel. */
function backend(options: DevMcpElysiaOptions = { allowClient: () => true }) {
  const dev = createDevMcpElysia(options);
  const endpoint = createMcpEndpoint({
    info: { name: "dev", version: "0.0.0" },
    authenticate: () => ({ id: "local" }),
    tools: () => devTools({ requests: dev.requests, routes: dev.routes }),
    logger: capturingLogger().logger,
  });
  const routes = new Elysia()
    .use(dev.plugin(endpoint))
    .get("/ok", () => ({ ok: true }))
    .get("/items/:id", ({ params }) => ({ id: params.id }))
    .get("/boom", () => {
      throw Object.assign(new Error("kaboom"), { code: "BOOM" });
    });
  const app = new Elysia()
    .onRequest(({ set }) => {
      set.headers["x-request-id"] = "req-1";
    })
    .onError({ as: "global" }, ({ set }) => {
      set.status = 500;
      return { error: "internal" };
    })
    .use(routes);
  return { app, dev };
}

// Elysia runs after-response hooks once the response is handed back, so a test waits a turn before reading.
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function hit(
  app: { handle: (request: Request) => Promise<Response> },
  path: string,
) {
  const response = await app.handle(new Request(`${BASE}${path}`));
  await settle();
  return response;
}

describe("createDevMcpElysia", () => {
  test("records each request with its route, status, request id and lifecycle spans", async () => {
    const { app, dev } = backend();
    await hit(app, "/ok");
    await hit(app, "/items/7");
    const [ok, item] = dev.requests.traces(10);
    expect(ok).toMatchObject({
      method: "GET",
      path: "/ok",
      route: "/ok",
      status: 200,
      requestId: "req-1",
    });
    expect(ok?.spans.map((span) => span.event)).toContain("handle");
    expect(item).toMatchObject({
      path: "/items/7",
      route: "/items/:id",
      status: 200,
    });
    expect(dev.requests.errors(10)).toEqual([]);
  });

  test("an error a global error plugin already answered is still recorded, with the step it was thrown in", async () => {
    const { app, dev } = backend();
    expect((await hit(app, "/boom")).status).toBe(500);
    const [failed] = dev.requests.errors(10);
    expect(failed).toMatchObject({ path: "/boom", status: 500 });
    expect(failed?.error).toMatchObject({
      name: "Error",
      message: "kaboom",
      code: "BOOM",
      event: "handle",
    });
    expect(failed?.error?.stack).toContain("kaboom");
  });

  test("a served app (Bun.serve) records spans and errors, and lets a loopback client in", async () => {
    const { app, dev } = backend({});
    app.listen({ port: 0, hostname: "127.0.0.1" });
    try {
      const origin = `http://127.0.0.1:${app.server?.port}`;
      await fetch(`${origin}/boom`);
      const refused = await fetch(`${origin}/dev-mcp`, {
        method: "POST",
        body: "{}",
      });
      await settle();
      const [failed] = dev.requests.errors(10);
      expect(failed?.error).toMatchObject({
        message: "kaboom",
        event: "handle",
      });
      expect(failed?.spans.map((span) => span.event)).toContain("handle");
      expect(refused.status).not.toBe(403);
      for (const header of DEV_PROXY_HEADERS) {
        const proxied = await fetch(`${origin}/dev-mcp`, {
          method: "POST",
          headers: { [header]: "203.0.113.9" },
          body: "{}",
        });
        expect(proxied.status).toBe(403);
      }
    } finally {
      app.stop();
    }
  });

  test("lists the routes of the app it is mounted on", async () => {
    const { dev } = backend();
    const paths = dev.routes
      .routes()
      .map((route) => `${route.method} ${route.path}`);
    expect(paths).toEqual(
      expect.arrayContaining(["GET /ok", "GET /items/:id", "GET /boom"]),
    );
  });

  test("serves MCP at its path, and its own requests are not recorded", async () => {
    const { app, dev } = backend();
    await hit(app, "/ok");
    const client = await httpClient((request) => app.handle(request), {
      url: ENDPOINT,
    });
    await settle();
    const result = await client.callTool({
      name: "recent_traces",
      arguments: {},
    });
    const traces = (result.structuredContent as { traces: { path: string }[] })
      .traces;
    expect(traces.map((trace) => trace.path)).toEqual(["/ok"]);
    expect(dev.requests.traces(10).map((trace) => trace.path)).toEqual(["/ok"]);
  });

  test("a client that is not on this machine is refused 403 with a code; by default with no address too", async () => {
    const { app } = backend({});
    const response = await app.handle(
      new Request(ENDPOINT, { method: "POST", body: "{}" }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: DEV_MCP_REMOTE_REFUSED_CODE },
    });
  });

  test("onRefused replaces the refusal; allowClient sees the request", async () => {
    const seen: string[] = [];
    const { app } = backend({
      allowClient: (_address, request) => {
        seen.push(request.method);
        return false;
      },
      onRefused: (_request, address) =>
        new Response(`nope ${address ?? "unknown"}`, { status: 451 }),
    });
    const response = await app.handle(
      new Request(ENDPOINT, { method: "POST", body: "{}" }),
    );
    expect(response.status).toBe(451);
    expect(await response.text()).toBe("nope unknown");
    expect(seen).toEqual(["POST"]);
  });

  test("isLocalClient refuses a loopback request carrying a proxy header", () => {
    const direct = new Request(ENDPOINT);
    const proxied = new Request(ENDPOINT, {
      headers: { "x-forwarded-for": "198.51.100.1" },
    });
    expect(isLocalClient("127.0.0.1", direct)).toBe(true);
    expect(isLocalClient("127.0.0.1", proxied)).toBe(false);
    expect(isLocalClient("192.168.1.2", direct)).toBe(false);
  });

  test.each([
    ["127.0.0.1", true],
    ["127.10.0.3", true],
    ["::1", true],
    ["::ffff:127.0.0.1", true],
    ["192.168.1.5", false],
    ["::ffff:10.0.0.1", false],
    ["1270.0.0.1", false],
    [undefined, false],
  ])("isLoopbackAddress(%p) is %p", (address, expected) => {
    expect(isLoopbackAddress(address)).toBe(expected);
  });
});
