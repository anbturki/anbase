import { describe, expect, test } from "bun:test";
import {
  CORS_ANY_ORIGIN,
  createSentLinkForwarder,
  createSentLinks,
  SentLinkConfigError,
  type SentLinkCorsOptions,
} from "../src";
import { API, recordingProxy, WEB } from "./fixtures";

const APP = "https://inspector.example";
const TOKEN = `${WEB}/auth/oauth2/token`;
const TABLE = {
  oauthToken: {
    published: "/auth/oauth2/token",
    internal: "/api/auth/oauth2/token",
  },
  oauthAuthorize: {
    published: "/auth/oauth2/authorize",
    internal: "/api/auth/oauth2/authorize",
  },
  errorPage: { published: "/auth/error", internal: null },
} as const;
const links = createSentLinks(TABLE);

function json(): Response {
  return new Response('{"access_token":"t"}', {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function forwarder(cors?: SentLinkCorsOptions) {
  const proxy = recordingProxy(json);
  return {
    proxy,
    forward: createSentLinkForwarder(links, { proxy, apiOrigin: API, cors }),
  };
}

const TOKEN_CORS: SentLinkCorsOptions = {
  links: ["oauthToken"],
  origins: [APP],
};

function preflightTo(url: string, origin: string, method = "POST"): Request {
  return new Request(url, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": method,
      "access-control-request-headers": "content-type",
    },
  });
}

describe("cors", () => {
  test("default: no CORS headers, and a preflight is a 405 like any other method", async () => {
    const { forward } = forwarder();
    const response = await forward(preflightTo(TOKEN, APP));
    expect(response.status).toBe(405);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    const post = await forward(
      new Request(TOKEN, { method: "POST", headers: { origin: APP } }),
    );
    expect(post.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("an allowed origin's preflight is answered here, never forwarded", async () => {
    const { proxy, forward } = forwarder(TOKEN_CORS);
    const response = await forward(preflightTo(TOKEN, APP));
    expect(response.status).toBe(204);
    expect(proxy.forwarded).toHaveLength(0);
    expect(Object.fromEntries(response.headers)).toEqual({
      "access-control-allow-origin": APP,
      "access-control-allow-methods": "GET, POST",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-max-age": "600",
      vary: "origin",
    });
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
  });

  test("the answer carries the origin, Vary and the body, and never credentials", async () => {
    const { forward } = forwarder(TOKEN_CORS);
    const response = await forward(
      new Request(TOKEN, {
        method: "POST",
        headers: { origin: APP },
        body: "grant_type=x",
      }),
    );
    expect(response.headers.get("access-control-allow-origin")).toBe(APP);
    expect(response.headers.get("vary")).toBe("origin");
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    expect(await response.text()).toBe('{"access_token":"t"}');
  });

  test("another origin gets no allow header and its preflight is not answered", async () => {
    const { forward } = forwarder(TOKEN_CORS);
    const other = "https://evil.example";
    const response = await forward(
      new Request(TOKEN, { method: "POST", headers: { origin: other } }),
    );
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("vary")).toBe("origin");
    expect((await forward(preflightTo(TOKEN, other))).status).toBe(405);
  });

  test("an entry not listed, such as the authorize endpoint, gets nothing", async () => {
    const { forward } = forwarder(TOKEN_CORS);
    const authorize = `${WEB}/auth/oauth2/authorize`;
    const response = await forward(
      new Request(authorize, { headers: { origin: APP } }),
    );
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("vary")).toBeNull();
  });

  test("a preflight for a method the entry does not forward is not answered", async () => {
    const { forward } = forwarder(TOKEN_CORS);
    expect((await forward(preflightTo(TOKEN, APP, "DELETE"))).status).toBe(405);
  });

  test("* allows any origin as *, and settings change the preflight", async () => {
    const { forward } = forwarder({
      links: ["oauthToken"],
      origins: [CORS_ANY_ORIGIN],
      allowedHeaders: ["content-type", "mcp-protocol-version"],
      exposedHeaders: ["www-authenticate"],
      maxAgeSeconds: 60,
    });
    const response = await forward(preflightTo(TOKEN, "https://any.example"));
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("access-control-allow-headers")).toBe(
      "content-type, mcp-protocol-version",
    );
    expect(response.headers.get("access-control-max-age")).toBe("60");
    const post = await forward(
      new Request(TOKEN, { method: "POST", headers: { origin: APP } }),
    );
    expect(post.headers.get("access-control-expose-headers")).toBe(
      "www-authenticate",
    );
  });

  test("origins can be a function", async () => {
    const { forward } = forwarder({
      links: ["oauthToken"],
      origins: (origin) => origin.endsWith(".example"),
    });
    const response = await forward(
      new Request(TOKEN, { method: "POST", headers: { origin: APP } }),
    );
    expect(response.headers.get("access-control-allow-origin")).toBe(APP);
  });

  test("bad settings fail at creation with a stable code", () => {
    const codeOf = (cors: SentLinkCorsOptions) => {
      try {
        createSentLinkForwarder(links, {
          proxy: recordingProxy(json),
          apiOrigin: API,
          cors,
        });
      } catch (error) {
        if (error instanceof SentLinkConfigError) return error.code;
        throw error;
      }
      return undefined;
    };
    const token = { links: ["oauthToken"] } as const;
    expect({
      unknown: codeOf({ links: ["nope"], origins: [APP] }),
      page: codeOf({ links: ["errorPage"], origins: [APP] }),
      anyMixed: codeOf({ ...token, origins: ["*", APP] }),
      path: codeOf({ ...token, origins: [`${APP}/`] }),
      defaultPort: codeOf({ ...token, origins: [`${APP}:443`] }),
      notHttp: codeOf({ ...token, origins: ["ftp://a.example"] }),
      nullOrigin: codeOf({ ...token, origins: ["null"] }),
      header: codeOf({ ...token, origins: [APP], allowedHeaders: ["a b"] }),
      headerCrlf: codeOf({
        ...token,
        origins: [APP],
        exposedHeaders: ["a\r\nb"],
      }),
      maxAge: codeOf({ ...token, origins: [APP], maxAgeSeconds: -1 }),
    }).toEqual({
      unknown: "CORS_UNKNOWN_LINK",
      page: "CORS_PAGE_LINK",
      anyMixed: "CORS_ANY_ORIGIN_NOT_ALONE",
      path: "CORS_INVALID_ORIGIN",
      defaultPort: "CORS_INVALID_ORIGIN",
      notHttp: "CORS_INVALID_ORIGIN",
      nullOrigin: "CORS_INVALID_ORIGIN",
      header: "CORS_INVALID_HEADER",
      headerCrlf: "CORS_INVALID_HEADER",
      maxAge: "CORS_INVALID_MAX_AGE",
    });
  });

  test("only the exact listed origin is allowed: no suffix, prefix, null, case or default-port match", async () => {
    const { forward } = forwarder(TOKEN_CORS);
    for (const origin of [
      `${APP}.evil.example`,
      "https://evil-inspector.example",
      "https://xinspector.example",
      "null",
      "HTTPS://INSPECTOR.EXAMPLE",
      `${APP}:443`,
      "http://inspector.example",
    ]) {
      const preflighted = await forward(preflightTo(TOKEN, origin));
      const posted = await forward(
        new Request(TOKEN, { method: "POST", headers: { origin } }),
      );
      expect({
        origin,
        preflight: preflighted.status,
        allow: posted.headers.get("access-control-allow-origin"),
      }).toEqual({ origin, preflight: 405, allow: null });
    }
  });

  test("Vary: Origin is on every answer from a CORS entry, Origin header or not", async () => {
    const { forward } = forwarder(TOKEN_CORS);
    const sameOrigin = await forward(new Request(TOKEN, { method: "POST" }));
    expect(sameOrigin.headers.get("vary")).toBe("origin");
    expect(sameOrigin.headers.get("access-control-allow-origin")).toBeNull();
    const probe = await forward(new Request(TOKEN, { method: "HEAD" }));
    expect(probe.headers.get("vary")).toBe("origin");
  });

  test("a preflight to an entry not listed is never answered as one", async () => {
    const { proxy, forward } = forwarder(TOKEN_CORS);
    const response = await forward(
      preflightTo(`${WEB}/auth/oauth2/authorize`, APP, "GET"),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(proxy.forwarded).toHaveLength(0);
  });
});
