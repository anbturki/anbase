import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  createFetchReverseProxy,
  createServiceBindingReverseProxy,
} from "@anbase/reverse-proxy";
import { createSentLinkForwarder } from "../src";
import { COOKIES, links, upstreamHeaders, WEB } from "./fixtures";

describe("over @anbase/reverse-proxy adapters", () => {
  let upstream: ReturnType<typeof Bun.serve>;
  const seen: { path: string; body: string; host: string | null }[] = [];

  beforeAll(() => {
    upstream = Bun.serve({
      port: 0,
      async fetch(request) {
        const url = new URL(request.url);
        seen.push({
          path: `${url.pathname}${url.search}`,
          body: await request.text(),
          host: request.headers.get("host"),
        });
        return new Response(null, { status: 302, headers: upstreamHeaders() });
      },
    });
  });

  afterAll(() => upstream.stop(true));

  test("the fetch adapter streams a form_post body and keeps every Set-Cookie", async () => {
    const apiOrigin = upstream.url.origin;
    const forward = createSentLinkForwarder(links, {
      proxy: createFetchReverseProxy(apiOrigin),
      apiOrigin,
    });
    const response = await forward(
      new Request(`${WEB}/auth/callback/apple`, {
        method: "POST",
        body: "code=c2&state=s2",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "content-length": "16",
        },
      }),
    );
    expect(seen.at(-1)).toEqual({
      path: "/api/auth/callback/apple",
      body: "code=c2&state=s2",
      host: upstream.url.host,
    });
    expect(response.status).toBe(302);
    expect(response.headers.getSetCookie()).toEqual(COOKIES);
  });

  test("a service binding receives the internal URL itself", async () => {
    const calls: string[] = [];
    const binding = {
      async fetch(input: RequestInfo | URL, init?: RequestInit) {
        calls.push(String(input));
        return fetch(
          new URL(new URL(String(input)).pathname, upstream.url),
          init,
        );
      },
    };
    const forward = createSentLinkForwarder(links, {
      proxy: createServiceBindingReverseProxy(binding),
      apiOrigin: "https://api.internal",
    });
    const response = await forward(
      new Request(`${WEB}/auth/sign-in-link?token=t`),
    );
    expect(calls).toEqual([
      "https://api.internal/api/auth/magic-link/verify?token=t",
    ]);
    expect(response.headers.getSetCookie()).toEqual(COOKIES);
  });
});
