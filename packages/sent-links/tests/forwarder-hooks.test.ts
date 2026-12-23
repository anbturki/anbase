import { describe, expect, test } from "bun:test";
import {
  createSentLinkForwarder,
  createSentLinks,
  defaultInternalPathMatcher,
  SentLinkConfigError,
  type SentLinkForwarderOptions,
  UNMAPPED_REDIRECT,
  UNMAPPED_REDIRECTS,
} from "../src";
import { API, links, recordingProxy, redirectTo, TABLE, WEB } from "./fixtures";

const SIGN_IN = `${WEB}/auth/sign-in-link?token=one-time`;
const UNPUBLISHED = `${API}/api/auth/error?error=state_mismatch`;

describe("onProbe", () => {
  test("default: a probe gets 204 and never reaches the api", async () => {
    const proxy = recordingProxy(redirectTo("/"));
    const forward = createSentLinkForwarder(links, { proxy, apiOrigin: API });
    const response = await forward(new Request(SIGN_IN, { method: "HEAD" }));
    expect(response.status).toBe(204);
    expect(proxy.forwarded).toHaveLength(0);
  });

  test("a hook replaces the probe answer, still without forwarding", async () => {
    const proxy = recordingProxy(redirectTo("/"));
    const forward = createSentLinkForwarder(links, {
      proxy,
      apiOrigin: API,
      onProbe: () => new Response(null, { status: 200 }),
    });
    const response = await forward(new Request(SIGN_IN, { method: "HEAD" }));
    expect(response.status).toBe(200);
    expect(proxy.forwarded).toHaveLength(0);
  });
});

describe("onNotAllowed", () => {
  test("a hook gets the request and the methods the entry takes", async () => {
    const seen: string[] = [];
    const forward = createSentLinkForwarder(links, {
      proxy: recordingProxy(redirectTo("/")),
      apiOrigin: API,
      onNotAllowed: (request, allowed) => {
        seen.push(request.method, ...allowed);
        return new Response("no", { status: 400 });
      },
    });
    const response = await forward(new Request(SIGN_IN, { method: "PUT" }));
    expect(response.status).toBe(400);
    expect(seen).toEqual(["PUT", "GET", "POST", "HEAD"]);
  });
});

describe("unmappedRedirects", () => {
  test("default keep: an unpublished internal path lands on the web origin as it is", async () => {
    const forward = createSentLinkForwarder(links, {
      proxy: recordingProxy(redirectTo(UNPUBLISHED)),
      apiOrigin: API,
    });
    const response = await forward(new Request(SIGN_IN));
    expect(response.headers.get("location")).toBe(
      `${WEB}/api/auth/error?error=state_mismatch`,
    );
  });

  test("unmatched answers with onUnmatched instead of the redirect", async () => {
    const forward = createSentLinkForwarder(links, {
      proxy: recordingProxy(redirectTo(UNPUBLISHED)),
      apiOrigin: API,
      unmappedRedirects: UNMAPPED_REDIRECT.unmatched,
      onUnmatched: () => new Response(null, { status: 299 }),
    });
    expect((await forward(new Request(SIGN_IN))).status).toBe(299);
  });

  test("refuse answers 502 by default, and onRefusedRedirect replaces it", async () => {
    const options = {
      proxy: recordingProxy(redirectTo("/api/auth/reset-password")),
      apiOrigin: API,
      unmappedRedirects: UNMAPPED_REDIRECT.refuse,
    };
    const refused = await createSentLinkForwarder(
      links,
      options,
    )(new Request(SIGN_IN));
    expect(refused.status).toBe(502);
    expect(refused.headers.get("location")).toBeNull();
    const seen: string[] = [];
    const hooked = await createSentLinkForwarder(links, {
      ...options,
      // The location is the api's internal URL: logged, never sent back.
      onRefusedRedirect: (_request, location) => {
        seen.push(location);
        return new Response(null, { status: 400 });
      },
    })(new Request(SIGN_IN));
    expect({ status: hooked.status, seen }).toEqual({
      status: 400,
      seen: ["/api/auth/reset-password"],
    });
  });

  test("refuse also catches protocol-relative and dot-segment paths, classified as the move would land them", async () => {
    for (const location of [
      "//evil.example/api/auth/error",
      "/.//api/auth/error",
      "/x/%2e%2e/api/auth/error",
      "/api/auth/%2E%2E/auth/error",
      `${WEB}/api/auth/error`,
    ]) {
      const forward = createSentLinkForwarder(links, {
        proxy: recordingProxy(redirectTo(location)),
        apiOrigin: API,
        unmappedRedirects: UNMAPPED_REDIRECT.refuse,
      });
      const response = await forward(new Request(SIGN_IN));
      expect({ location, status: response.status }).toEqual({
        location,
        status: 502,
      });
    }
  });

  test("a dot-slash Location to a published internal path is mapped, never leaked", async () => {
    for (const unmappedRedirects of UNMAPPED_REDIRECTS) {
      const forward = createSentLinkForwarder(links, {
        proxy: recordingProxy(
          redirectTo("/.//api/auth/magic-link/verify?token=t"),
        ),
        apiOrigin: API,
        unmappedRedirects,
      });
      const response = await forward(new Request(SIGN_IN));
      expect({
        unmappedRedirects,
        location: response.headers.get("location"),
      }).toEqual({
        unmappedRedirects,
        location: `${WEB}/auth/sign-in-link?token=t`,
      });
    }
  });

  test("a Location that is not a URL goes to onRefusedRedirect in every mode, never a crash", async () => {
    for (const unmappedRedirects of UNMAPPED_REDIRECTS) {
      const forward = createSentLinkForwarder(links, {
        proxy: recordingProxy(redirectTo("http://[bad")),
        apiOrigin: API,
        unmappedRedirects,
      });
      const response = await forward(new Request(SIGN_IN));
      expect({ unmappedRedirects, status: response.status }).toEqual({
        unmappedRedirects,
        status: 502,
      });
    }
  });

  test("published internal paths and app pages are never counted as unmapped", async () => {
    for (const location of [
      `${API}/api/auth/callback/google?code=x`,
      "/dashboard",
      `${WEB}/settings`,
      "https://elsewhere.example/a",
    ]) {
      const forward = createSentLinkForwarder(links, {
        proxy: recordingProxy(redirectTo(location)),
        apiOrigin: API,
        unmappedRedirects: UNMAPPED_REDIRECT.refuse,
      });
      expect((await forward(new Request(SIGN_IN))).status).toBe(302);
    }
  });

  test("isInternalPath replaces the classifier", async () => {
    const forward = createSentLinkForwarder(links, {
      proxy: recordingProxy(redirectTo("/dashboard")),
      apiOrigin: API,
      unmappedRedirects: UNMAPPED_REDIRECT.refuse,
      isInternalPath: (pathname) => pathname === "/dashboard",
    });
    expect((await forward(new Request(SIGN_IN))).status).toBe(502);
  });

  test("the default classifier is the mount every internal path shares", () => {
    const matches = defaultInternalPathMatcher(TABLE);
    expect(matches("/api/auth/error")).toBe(true);
    expect(matches("/api/auth")).toBe(true);
    expect(matches("/api/authx")).toBe(false);
    expect(matches("/dashboard")).toBe(false);
    const split = createSentLinks({
      a: { published: "/a", internal: "/one/x" },
      b: { published: "/b", internal: "/two/x" },
    });
    expect(defaultInternalPathMatcher(split.table)("/one/x")).toBe(false);
  });

  test("an unknown mode from untyped config fails at creation", () => {
    const options: SentLinkForwarderOptions = {
      proxy: recordingProxy(redirectTo("/")),
      apiOrigin: API,
    };
    Reflect.set(options, "unmappedRedirects", "drop");
    let code: string | undefined;
    try {
      createSentLinkForwarder(links, options);
    } catch (error) {
      if (error instanceof SentLinkConfigError) code = error.code;
    }
    expect(code).toBe("INVALID_UNMAPPED_REDIRECTS");
  });
});

describe("option refusals carry a stable code", () => {
  test("maxFormBytes, relayedHeaders, location and overlapping methods", () => {
    const codeOf = (extra: Partial<SentLinkForwarderOptions>) => {
      const options: SentLinkForwarderOptions = {
        proxy: recordingProxy(redirectTo("/")),
        apiOrigin: API,
        ...extra,
      };
      try {
        createSentLinkForwarder(links, options);
      } catch (error) {
        if (error instanceof SentLinkConfigError) return error.code;
        throw error;
      }
      return undefined;
    };
    const badLocation: Partial<SentLinkForwarderOptions> = {};
    Reflect.set(badLocation, "location", "rewrite");
    expect({
      maxFormBytes: codeOf({ maxFormBytes: 0 }),
      relayed: codeOf({ relayedHeaders: ["Set-Cookie"] }),
      location: codeOf(badLocation),
      methods: codeOf({ probeMethods: ["GET"] }),
    }).toEqual({
      maxFormBytes: "INVALID_MAX_FORM_BYTES",
      relayed: "RESERVED_RELAYED_HEADER",
      location: "INVALID_LOCATION_MODE",
      methods: "METHOD_FORWARDED_AND_PROBED",
    });
  });
});
