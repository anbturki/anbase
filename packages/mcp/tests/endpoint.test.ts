import { describe, expect, test } from "bun:test";
import { ForbiddenError } from "@anbase/errors";
import { z } from "zod";
import { TOOL_EFFECT } from "../src/annotations";
import {
  createMcpEndpoint,
  LEGACY_OPENING,
  MCP_CALL_OUTCOME,
  MCP_ENDPOINT_DEFAULTS,
  type McpEndpointConfig,
  type McpToolCall,
  mcpTool,
  RESULT_TOO_LARGE_CODE,
  type ToolCallContext,
} from "../src/http";
import { fail, INTERNAL_FAILURE_CODE } from "../src/result";
import {
  capturingLogger,
  ENDPOINT_URL,
  ERAS,
  httpClient,
  LEGACY,
  textPayload,
} from "./endpoint-support";

interface Principal {
  user: string;
  team: string;
  admin: boolean;
}

const PRINCIPALS: Record<string, Principal> = {
  "alice-token": { user: "alice", team: "t1", admin: true },
  "bob-token": { user: "bob", team: "t2", admin: false },
};

const whoami = mcpTool(
  {
    name: "whoami",
    title: "Who am I",
    description: "The caller's user and team.",
    input: z.object({}),
    output: z.object({ user: z.string(), team: z.string() }),
    behaviour: { effect: TOOL_EFFECT.read },
  },
  (_args, call: ToolCallContext<Principal>) => ({
    user: call.principal.user,
    team: call.principal.team,
  }),
);

const purge = mcpTool(
  {
    name: "purge",
    title: "Purge",
    description: "Deletes everything.",
    input: z.object({ confirm: z.boolean() }),
    behaviour: { effect: TOOL_EFFECT.destructive },
  },
  () => ({ purged: true }),
  {
    authorize: (args) => {
      if (!args.confirm) throw new ForbiddenError("Pass confirm: true.");
    },
  },
);

const leak = mcpTool(
  {
    name: "leak",
    title: "Leak",
    description: "Throws an internal error.",
    input: z.object({}),
    behaviour: { effect: TOOL_EFFECT.read },
  },
  () => {
    throw new Error("connection to postgres://admin:hunter2@db failed");
  },
);

const big = mcpTool(
  {
    name: "big",
    title: "Big",
    description: "Returns a long string.",
    input: z.object({ size: z.number() }),
    behaviour: { effect: TOOL_EFFECT.read },
  },
  (args) => "x".repeat(args.size),
);

function endpointWith(overrides: Partial<McpEndpointConfig<Principal>> = {}) {
  const { logger, lines } = capturingLogger();
  const calls: McpToolCall<Principal>[] = [];
  const endpoint = createMcpEndpoint<Principal>({
    info: { name: "test", version: "0.0.0" },
    authenticate: (request) => {
      const token = request.headers
        .get("authorization")
        ?.slice("Bearer ".length);
      return (token && PRINCIPALS[token]) || null;
    },
    tools: (principal) =>
      principal.admin ? [whoami, purge, leak, big] : [whoami],
    logger,
    onCall: (call) => {
      calls.push(call);
    },
    ...overrides,
  });
  return { endpoint, lines, calls };
}

function post(headers: Record<string, string> = {}): Request {
  return new Request(ENDPOINT_URL, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
}

describe("authentication", () => {
  test("no credentials answers 401 with a Bearer challenge and a code", async () => {
    const { endpoint } = endpointWith();
    const response = await endpoint.fetch(post());
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(await response.json()).toEqual({
      error: {
        code: "unauthenticated",
        message: "Authentication is required.",
      },
    });
  });

  test("undefined from authenticate is refused like null, on both eras", async () => {
    const { endpoint } = endpointWith({ authenticate: () => undefined });
    const response = await endpoint.fetch(post());
    expect(response.status).toBe(401);
    for (const [, mode] of ERAS) {
      const refused = await httpClient(endpoint.fetch, { mode }).then(
        () => "connected",
        (error: unknown) => String(error),
      );
      expect(refused).not.toBe("connected");
    }
  });

  test("an inferred authenticate that falls off its end refuses the anonymous caller", async () => {
    const valid = (request: Request) =>
      request.headers.get("authorization") === "Bearer alice-token";
    const { logger } = capturingLogger();
    const endpoint = createMcpEndpoint({
      info: { name: "inferred", version: "0.0.0" },
      authenticate: async (request) => {
        if (valid(request)) return { user: "alice" };
      },
      tools: () => [],
      logger,
    });
    expect((await endpoint.fetch(post())).status).toBe(401);
  });

  test("a Response from authenticate is answered as it is", async () => {
    const challenge = new Response(null, {
      status: 401,
      headers: { "www-authenticate": 'Bearer resource_metadata="x"' },
    });
    const { endpoint } = endpointWith({ authenticate: () => challenge });
    const response = await endpoint.fetch(post());
    expect(response).toBe(challenge);
  });

  test("unauthenticated replaces the default refusal", async () => {
    const { endpoint } = endpointWith({
      unauthenticated: () => new Response("sign in", { status: 418 }),
    });
    const response = await endpoint.fetch(post());
    expect(response.status).toBe(418);
  });

  test("a client-safe AppError from authenticate keeps its status and code", async () => {
    const { endpoint } = endpointWith({
      authenticate: () => {
        throw new ForbiddenError("This team is suspended.");
      },
    });
    const response = await endpoint.fetch(post());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "forbidden", message: "This team is suspended." },
    });
  });

  test("any other authenticate failure is masked and logged", async () => {
    const { endpoint, lines } = endpointWith({
      authenticate: () => {
        throw new Error("redis at 10.0.0.3 refused");
      },
    });
    const response = await endpoint.fetch(post());
    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).not.toContain("10.0.0.3");
    expect(JSON.parse(body).error.code).toBe(INTERNAL_FAILURE_CODE);
    expect(lines.join("")).toContain("mcp authenticate failed");
  });

  test("authenticateFailed replaces the answer to a throw", async () => {
    const thrown: unknown[] = [];
    const { endpoint } = endpointWith({
      authenticate: () => {
        throw new Error("down");
      },
      authenticateFailed: (error) => {
        thrown.push(error);
        return new Response("try later", { status: 503 });
      },
    });
    const response = await endpoint.fetch(post());
    expect(response.status).toBe(503);
    expect(thrown).toHaveLength(1);
  });
});

describe("host", () => {
  test("with allowedHosts, a Host naming another host is refused before authenticating (DNS rebinding)", async () => {
    let authenticated = false;
    const { endpoint } = endpointWith({
      allowedHosts: ["localhost"],
      authenticate: () => {
        authenticated = true;
        return null;
      },
    });
    const rebound = new Request("http://evil.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "evil.example",
        origin: "http://evil.example",
      },
      body: "{}",
    });
    const response = await endpoint.fetch(rebound);
    expect(response.status).toBe(403);
    expect(authenticated).toBe(false);
  });

  test("without allowedHosts the same-host Origin check lets a rebound request through", async () => {
    const { endpoint } = endpointWith();
    const rebound = new Request("http://evil.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://evil.example",
      },
      body: "{}",
    });
    expect((await endpoint.fetch(rebound)).status).toBe(401);
  });

  test("an allowed Host passes", async () => {
    const { endpoint } = endpointWith({ allowedHosts: ["localhost"] });
    expect(
      (await endpoint.fetch(post({ host: "localhost:3000" }))).status,
    ).toBe(401);
  });
});

describe("origin", () => {
  test("a browser Origin naming another host is refused before authenticating", async () => {
    let authenticated = false;
    const { endpoint } = endpointWith({
      authenticate: () => {
        authenticated = true;
        return null;
      },
    });
    const response = await endpoint.fetch(
      post({ origin: "https://evil.example" }),
    );
    expect(response.status).toBe(403);
    expect(authenticated).toBe(false);
  });

  test("the request's own host and allowedOriginHosts pass", async () => {
    const { endpoint } = endpointWith({ allowedOriginHosts: ["app.example"] });
    const own = await endpoint.fetch(post({ origin: "http://localhost:3000" }));
    const allowed = await endpoint.fetch(
      post({ origin: "https://app.example" }),
    );
    expect(own.status).toBe(401);
    expect(allowed.status).toBe(401);
  });

  test("checkOrigin replaces the default check, and may be async", async () => {
    const { endpoint } = endpointWith({ checkOrigin: async () => undefined });
    const response = await endpoint.fetch(
      post({ origin: "https://evil.example" }),
    );
    expect(response.status).toBe(401);
  });
});

describe.each(ERAS)("over MCP %s", (_era, mode) => {
  test("each principal lists only its own tools", async () => {
    const { endpoint } = endpointWith();
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const bob = await httpClient(endpoint.fetch, { token: "bob-token", mode });
    const aliceTools = (await alice.listTools()).tools.map((tool) => tool.name);
    const bobTools = (await bob.listTools()).tools.map((tool) => tool.name);
    expect(aliceTools.sort()).toEqual(["big", "leak", "purge", "whoami"]);
    expect(bobTools).toEqual(["whoami"]);
  });

  test("a tool runs as the principal the request authenticated as", async () => {
    const { endpoint } = endpointWith();
    const bob = await httpClient(endpoint.fetch, { token: "bob-token", mode });
    const result = await bob.callTool({ name: "whoami", arguments: {} });
    expect(result.structuredContent).toEqual({ user: "bob", team: "t2" });
  });

  test("a principal cannot call a tool it was not given", async () => {
    const { endpoint, calls } = endpointWith();
    const bob = await httpClient(endpoint.fetch, { token: "bob-token", mode });
    const outcome = await bob
      .callTool({ name: "purge", arguments: { confirm: true } })
      .then(
        (result) => JSON.stringify(result),
        (error: unknown) => String(error),
      );
    expect(outcome).toContain("purge");
    expect(outcome).not.toContain('"purged":true');
    expect(calls).toEqual([]);
  });

  test("annotations come from the tool's behaviour", async () => {
    const { endpoint } = endpointWith();
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const { tools } = await alice.listTools();
    const annotations = Object.fromEntries(
      tools.map((tool) => [tool.name, tool.annotations]),
    );
    expect(annotations.whoami).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(annotations.purge?.destructiveHint).toBe(true);
    expect(annotations.purge?.readOnlyHint).toBe(false);
  });
});

describe.each(ERAS)("tool errors over MCP %s", (_era, mode) => {
  test("an unexpected error reaches the caller as INTERNAL, never its message", async () => {
    const { endpoint, lines, calls } = endpointWith();
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const result = await alice.callTool({ name: "leak", arguments: {} });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("hunter2");
    expect(textPayload(result)).toMatchObject({ code: INTERNAL_FAILURE_CODE });
    expect(lines.join("")).toContain("hunter2");
    expect(calls.map((call) => call.outcome)).toEqual([
      MCP_CALL_OUTCOME.failed,
    ]);
  });

  test("a client-safe AppError keeps its message and code", async () => {
    const { endpoint, calls } = endpointWith();
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const result = await alice.callTool({
      name: "purge",
      arguments: { confirm: false },
    });
    expect(textPayload(result)).toEqual({
      error: "Pass confirm: true.",
      code: "forbidden",
    });
    expect(calls[0]).toMatchObject({
      tool: "purge",
      outcome: MCP_CALL_OUTCOME.refused,
      code: "forbidden",
    });
  });
});

describe.each(ERAS)("maxResultBytes over MCP %s", (_era, mode) => {
  test("a result over the cap becomes RESULT_TOO_LARGE", async () => {
    const { endpoint, calls } = endpointWith({ maxResultBytes: 1_000 });
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const small = await alice.callTool({
      name: "big",
      arguments: { size: 10 },
    });
    const large = await alice.callTool({
      name: "big",
      arguments: { size: 2_000 },
    });
    expect(small.isError).toBeFalsy();
    expect(large.isError).toBe(true);
    expect(textPayload(large)).toMatchObject({ code: RESULT_TOO_LARGE_CODE });
    expect(calls.map((call) => call.outcome)).toEqual([
      MCP_CALL_OUTCOME.ok,
      MCP_CALL_OUTCOME.too_large,
    ]);
  });

  test("the default cap is MCP_ENDPOINT_DEFAULTS.maxResultBytes", async () => {
    const { endpoint } = endpointWith();
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const under = MCP_ENDPOINT_DEFAULTS.maxResultBytes - 1_000;
    const over = MCP_ENDPOINT_DEFAULTS.maxResultBytes;
    const fits = await alice.callTool({
      name: "big",
      arguments: { size: under },
    });
    const spills = await alice.callTool({
      name: "big",
      arguments: { size: over },
    });
    expect(fits.isError).toBeFalsy();
    expect(spills.isError).toBe(true);
  });

  test("a tool's own maxResultBytes wins over the endpoint's", async () => {
    const roomy = mcpTool(
      {
        name: "roomy",
        title: "Roomy",
        description: "A long string, allowed.",
        input: z.object({}),
      },
      () => "x".repeat(2_000),
      { maxResultBytes: 10_000 },
    );
    const { endpoint } = endpointWith({
      maxResultBytes: 1_000,
      tools: () => [roomy],
    });
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const result = await alice.callTool({ name: "roomy", arguments: {} });
    expect(result.isError).toBeFalsy();
  });

  test("a throwing tooLarge falls back to the default refusal, never its message", async () => {
    const { endpoint, lines } = endpointWith({
      maxResultBytes: 1_000,
      tooLarge: () => {
        throw new Error("TOOLARGE-SECRET");
      },
    });
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const result = await alice.callTool({
      name: "big",
      arguments: { size: 2_000 },
    });
    expect(JSON.stringify(result)).not.toContain("TOOLARGE-SECRET");
    expect(textPayload(result)).toMatchObject({ code: RESULT_TOO_LARGE_CODE });
    expect(lines.join("")).toContain("mcp tooLarge failed");
  });

  test("tooLarge replaces the refusal", async () => {
    const { endpoint } = endpointWith({
      maxResultBytes: 1_000,
      tooLarge: (details) => fail(`${details.tool} ${details.bytes}`, "SHRINK"),
    });
    const alice = await httpClient(endpoint.fetch, {
      token: "alice-token",
      mode,
    });
    const result = await alice.callTool({
      name: "big",
      arguments: { size: 2_000 },
    });
    expect(textPayload(result)).toMatchObject({ code: "SHRINK" });
  });
});

describe("result caps", () => {
  test("a cap that is not a positive whole number is refused when the endpoint or tool is built", () => {
    expect(() =>
      endpointWith({ maxResultBytes: Number.POSITIVE_INFINITY }),
    ).toThrow("maxResultBytes must be a positive whole number");
    expect(() => endpointWith({ maxResultBytes: 0 })).toThrow(
      "positive whole number",
    );
    expect(() =>
      mcpTool(
        {
          name: "open",
          title: "Open",
          description: "No cap.",
          input: z.object({}),
        },
        () => "x",
        { maxResultBytes: Number.POSITIVE_INFINITY },
      ),
    ).toThrow("open: maxResultBytes must be a positive whole number");
  });
});

describe.each(ERAS)("concurrent principals over MCP %s", (_era, mode) => {
  test("interleaved calls from many principals never see each other", async () => {
    const PRINCIPAL_COUNT = 20;
    const CALLS_EACH = 5;
    const users = Array.from(
      { length: PRINCIPAL_COUNT },
      (_, index) => `user-${index}`,
    );
    const { logger } = capturingLogger();
    const endpoint = createMcpEndpoint<Principal>({
      info: { name: "concurrent", version: "0.0.0" },
      authenticate: (request) => {
        const user = request.headers
          .get("authorization")
          ?.slice("Bearer ".length);
        return user === undefined
          ? null
          : { user, team: `team-of-${user}`, admin: false };
      },
      tools: () => [whoami],
      logger,
    });
    const clients = await Promise.all(
      users.map((user) => httpClient(endpoint.fetch, { token: user, mode })),
    );
    const calls = clients.flatMap((client, index) =>
      Array.from({ length: CALLS_EACH }, async () => {
        const result = await client.callTool({ name: "whoami", arguments: {} });
        return { asked: users[index], got: result.structuredContent };
      }),
    );
    for (const { asked, got } of await Promise.all(calls)) {
      expect(got).toEqual({ user: asked, team: `team-of-${asked}` });
    }
  });
});

describe("onCall", () => {
  test("hears the principal, the tool, the outcome and the duration", async () => {
    const { endpoint, calls } = endpointWith();
    const bob = await httpClient(endpoint.fetch, { token: "bob-token" });
    await bob.callTool({ name: "whoami", arguments: {} });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.principal).toEqual(PRINCIPALS["bob-token"]);
    expect(calls[0]?.tool).toBe("whoami");
    expect(calls[0]?.outcome).toBe(MCP_CALL_OUTCOME.ok);
    expect(calls[0]?.code).toBeUndefined();
    expect(calls[0]?.durationMs).toBeGreaterThanOrEqual(0);
  });

  test("a throwing onCall is logged and the result still arrives", async () => {
    const { endpoint, lines } = endpointWith({
      onCall: () => {
        throw new Error("meter down");
      },
    });
    const bob = await httpClient(endpoint.fetch, { token: "bob-token" });
    const result = await bob.callTool({ name: "whoami", arguments: {} });
    expect(result.structuredContent).toEqual({ user: "bob", team: "t2" });
    expect(lines.join("")).toContain("mcp onCall failed");
  });
});

describe("legacy", () => {
  test("reject refuses a 2025-era client", async () => {
    const { endpoint } = endpointWith({ legacy: LEGACY_OPENING.reject });
    const error = await httpClient(endpoint.fetch, {
      token: "bob-token",
      mode: LEGACY,
    }).then(
      () => undefined,
      (failure: unknown) => failure,
    );
    expect(error).toBeDefined();
  });
});
