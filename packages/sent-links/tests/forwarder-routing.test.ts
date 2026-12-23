import { describe, expect, test } from "bun:test";
import {
  createSentLinkForwarder,
  createSentLinks,
  SENT_LINK_LOCATION_MODE,
} from "../src";
import { API, links, recordingProxy, redirectTo, WEB } from "./fixtures";

const SIGN_IN = `${WEB}/auth/sign-in-link?token=one-time`;

describe("methods", () => {
  test("a method neither forwarded nor a probe is a 405 naming the allowed ones", async () => {
    const proxy = recordingProxy(redirectTo("/"));
    const forward = createSentLinkForwarder(links, { proxy, apiOrigin: API });
    const response = await forward(new Request(SIGN_IN, { method: "PUT" }));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST, HEAD");
    expect(proxy.forwarded).toHaveLength(0);
  });

  test("HEAD is forwarded once it moves from probeMethods to forwardedMethods", async () => {
    const proxy = recordingProxy(() => new Response(null, { status: 200 }));
    const forward = createSentLinkForwarder(links, {
      proxy,
      apiOrigin: API,
      forwardedMethods: ["get", "head"],
      probeMethods: [],
    });
    const response = await forward(new Request(SIGN_IN, { method: "HEAD" }));
    expect(response.status).toBe(200);
    expect(proxy.forwarded[0]?.method).toBe("HEAD");
    const post = await forward(new Request(SIGN_IN, { method: "POST" }));
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
  });

  test("a method in both lists fails at creation", () => {
    expect(() =>
      createSentLinkForwarder(links, {
        proxy: recordingProxy(redirectTo("/")),
        apiOrigin: API,
        probeMethods: ["HEAD", "get"],
      }),
    ).toThrow("GET cannot be both forwarded and a probe");
  });
});

describe("onUnmatched", () => {
  test("a path with no forwarded entry falls through, never reaching the api", async () => {
    const proxy = recordingProxy(redirectTo("/"));
    const forward = createSentLinkForwarder(links, {
      proxy,
      apiOrigin: API,
      onUnmatched: (request) =>
        new Response(new URL(request.url).pathname, { status: 299 }),
    });
    const response = await forward(new Request(`${WEB}/auth/error`));
    expect(response.status).toBe(299);
    expect(await response.text()).toBe("/auth/error");
    expect(proxy.forwarded).toHaveLength(0);
  });

  test("two forwarders with different location modes chain", async () => {
    const webhooks = createSentLinks({
      receipt: { published: "/r/:id", internal: "/api/receipts/:id" },
    });
    const first = createSentLinkForwarder(links, {
      proxy: recordingProxy(redirectTo(`${API}/dashboard`)),
      apiOrigin: API,
    });
    const chained = createSentLinkForwarder(webhooks, {
      proxy: recordingProxy(redirectTo(`${API}/receipts/7/view`)),
      apiOrigin: API,
      location: SENT_LINK_LOCATION_MODE.passThrough,
      onUnmatched: first,
    });
    const own = await chained(new Request(`${WEB}/r/7`));
    expect(own.headers.get("location")).toBe(`${API}/receipts/7/view`);
    const fallen = await chained(new Request(SIGN_IN));
    expect(fallen.headers.get("location")).toBe(`${WEB}/dashboard`);
  });
});

describe("webOrigin", () => {
  test("pins where redirects move, whatever Host the request carried", async () => {
    const forward = createSentLinkForwarder(links, {
      proxy: recordingProxy(redirectTo(`${API}/dashboard`)),
      apiOrigin: API,
      webOrigin: "https://app.example.test/ignored/path",
    });
    const response = await forward(
      new Request("http://attacker.test/auth/sign-in-link?token=t"),
    );
    expect(response.headers.get("location")).toBe(
      "https://app.example.test/dashboard",
    );
  });
});

describe("validation at creation", () => {
  test.each([
    ["apiOrigin", { apiOrigin: "javascript:alert(1)" }],
    ["apiOrigin", { apiOrigin: "not a url" }],
    ["webOrigin", { apiOrigin: API, webOrigin: "file:///etc" }],
    ["extraApiOrigins", { apiOrigin: API, extraApiOrigins: ["data:,x"] }],
  ])("refuses a non-http(s) %s", (option, origins) => {
    expect(() =>
      createSentLinkForwarder(links, {
        proxy: recordingProxy(redirectTo("/")),
        ...origins,
      }),
    ).toThrow(`${option} must be an http(s) URL`);
  });

  test("a method listed twice is allowed once", async () => {
    const forward = createSentLinkForwarder(links, {
      proxy: recordingProxy(redirectTo("/")),
      apiOrigin: API,
      forwardedMethods: ["GET", "get", "POST"],
    });
    const response = await forward(new Request(SIGN_IN, { method: "PUT" }));
    expect(response.headers.get("allow")).toBe("GET, POST, HEAD");
  });
});

test.each([
  "/auth/callback/x%2Fy",
  "/auth/callback/x%2fy",
  "/auth/callback/x%5Cy",
])(
  "a :param holding an encoded separator (%p) is a 404 that never reaches the api",
  async (path) => {
    const proxy = recordingProxy(redirectTo("/"));
    const forward = createSentLinkForwarder(links, { proxy, apiOrigin: API });
    const response = await forward(new Request(`${WEB}${path}`));
    expect(response.status).toBe(404);
    expect(proxy.forwarded).toHaveLength(0);
  },
);
