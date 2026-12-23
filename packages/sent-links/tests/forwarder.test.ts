import { describe, expect, test } from "bun:test";
import { createSentLinkForwarder, type SentLinkForwarderOptions } from "../src";
import {
  API,
  COOKIES,
  links,
  recordingProxy,
  redirectTo,
  upstreamHeaders,
  WEB,
} from "./fixtures";

describe("createSentLinkForwarder", () => {
  test("forwards to the internal URL and relays status, Location and every Set-Cookie, nothing else", async () => {
    const proxy = recordingProxy(
      () => new Response(null, { status: 302, headers: upstreamHeaders() }),
    );
    const forward = createSentLinkForwarder(links, { proxy, apiOrigin: API });
    const response = await forward(
      new Request(`${WEB}/auth/callback/google?code=c1&state=s1`, {
        headers: { cookie: "better-auth.state=s1" },
      }),
    );

    const [sent] = proxy.forwarded;
    expect(sent?.url).toBe(`${API}/api/auth/callback/google?code=c1&state=s1`);
    expect(sent?.method).toBe("GET");
    expect(sent?.headers.get("cookie")).toBe("better-auth.state=s1");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${WEB}/dashboard`);
    expect(response.headers.getSetCookie()).toEqual(COOKIES);
    expect(response.headers.get("content-type")).toBe("text/plain");
    expect(response.headers.get("x-internal")).toBeNull();
  });

  test("a POST keeps its body; an unpublished path or a page is a 404 that never reaches the api", async () => {
    const proxy = recordingProxy(() => new Response(null, { status: 302 }));
    const forward = createSentLinkForwarder(links, { proxy, apiOrigin: API });
    await forward(
      new Request(`${WEB}/auth/callback/apple`, {
        method: "POST",
        body: "code=c2&state=s2",
        headers: { "content-type": "application/x-www-form-urlencoded" },
      }),
    );
    const [sent] = proxy.forwarded;
    expect(sent?.method).toBe("POST");
    expect(await sent?.text()).toBe("code=c2&state=s2");

    for (const path of ["/auth/nowhere", "/auth/error", "/api/auth/error"]) {
      const missing = await forward(new Request(`${WEB}${path}`));
      expect(missing.status).toBe(404);
    }
    expect(proxy.forwarded).toHaveLength(1);
  });

  test("a HEAD on a published path is answered with 204 and never forwarded", async () => {
    const proxy = recordingProxy(redirectTo(`${API}/dashboard`));
    const forward = createSentLinkForwarder(links, { proxy, apiOrigin: API });
    const probe = await forward(
      new Request(`${WEB}/auth/sign-in-link?token=one-time`, {
        method: "HEAD",
      }),
    );
    expect(probe.status).toBe(204);
    expect(proxy.forwarded).toHaveLength(0);
  });

  test("relayedHeaders replaces the default list; Location and Set-Cookie cannot be listed", async () => {
    const proxy = recordingProxy(
      () => new Response(null, { status: 302, headers: upstreamHeaders() }),
    );
    const forward = createSentLinkForwarder(links, {
      proxy,
      apiOrigin: API,
      relayedHeaders: ["X-Internal"],
    });
    const response = await forward(new Request(`${WEB}/auth/sign-in-link`));
    expect(response.headers.get("x-internal")).toBe("leak");
    expect(response.headers.get("content-type")).toBeNull();
    expect(response.headers.getSetCookie()).toEqual(COOKIES);

    for (const reserved of ["Set-Cookie", "location"]) {
      expect(() =>
        createSentLinkForwarder(links, {
          proxy,
          apiOrigin: API,
          relayedHeaders: [reserved],
        }),
      ).toThrow("Location and every Set-Cookie are always relayed");
    }
  });

  test("requestUrl reads the URL the browser asked for when the platform rewrote request.url", async () => {
    const proxy = recordingProxy(redirectTo("/dashboard"));
    const initialUrlHeader = "x-initial-url";
    const forward = createSentLinkForwarder(links, {
      proxy,
      apiOrigin: API,
      requestUrl: (request) =>
        request.headers.get(initialUrlHeader) ?? request.url,
    });
    const response = await forward(
      new Request("http://internal.test/", {
        headers: { [initialUrlHeader]: `${WEB}/auth/sign-in-link?token=t` },
      }),
    );
    expect(proxy.forwarded[0]?.url).toBe(
      `${API}/api/auth/magic-link/verify?token=t`,
    );
    expect(response.headers.get("location")).toBe(`${WEB}/dashboard`);
  });

  test("an unknown location mode from untyped config fails at creation", () => {
    const options: SentLinkForwarderOptions = {
      proxy: recordingProxy(redirectTo("/")),
      apiOrigin: API,
    };
    Reflect.set(options, "location", "rewrite");
    expect(() => createSentLinkForwarder(links, options)).toThrow(
      'location must be one of rewrite-to-web, pass-through, not "rewrite".',
    );
  });
});
