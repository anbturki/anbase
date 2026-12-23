import { describe, expect, test } from "bun:test";
import { createSentLinks, type SentLinkTable } from "../src";
import { API, links, TABLE, WEB } from "./fixtures";

const loose = createSentLinks<SentLinkTable>(TABLE);

function magicLinkUrl(): string {
  const url = new URL("/api/auth/magic-link/verify", API);
  url.searchParams.set("token", "tok123");
  url.searchParams.set("callbackURL", `${WEB}/dashboard`);
  return url.toString();
}

describe("publishedUrl", () => {
  test("moves an internal URL onto the published path, query kept", () => {
    const mailed = links.publishedUrl("magicLinkVerify", magicLinkUrl(), WEB);
    expect(mailed).toBe(
      `${WEB}/auth/sign-in-link?token=tok123&callbackURL=${encodeURIComponent(`${WEB}/dashboard`)}`,
    );
  });

  test("carries a :param across", () => {
    expect(
      links.publishedUrl("oauthCallback", "/api/auth/callback/google", WEB),
    ).toBe(`${WEB}/auth/callback/google`);
  });

  test("throws on an unmapped key, a prototype key or a path outside the entry", () => {
    expect(() =>
      loose.publishedUrl("passwordReset", `${API}/api/auth/reset`, WEB),
    ).toThrow('No published path for sent link "passwordReset".');
    expect(() =>
      loose.publishedUrl("toString", `${API}/api/auth/reset`, WEB),
    ).toThrow("No published path");
    expect(() =>
      links.publishedUrl("magicLinkVerify", `${API}/api/auth/other`, WEB),
    ).toThrow(
      '/api/auth/other is not sent link "magicLinkVerify" (/api/auth/magic-link/verify).',
    );
    expect(() =>
      links.publishedUrl("oauthCallback", `${API}/api/auth/callback/`, WEB),
    ).toThrow('is not sent link "oauthCallback"');
  });

  test("a page entry refuses publishedUrl, a forwarded one refuses pageUrl", () => {
    expect(() => loose.publishedUrl("errorPage", `${API}/x`, WEB)).toThrow(
      'Sent link "errorPage" is a page; use pageUrl.',
    );
    expect(() => loose.pageUrl("magicLinkVerify", WEB)).toThrow(
      'Sent link "magicLinkVerify" is forwarded, not a page.',
    );
  });
});

describe("pageUrl and internalUrlFor", () => {
  test("a page is served on the web origin and never forwarded", () => {
    const errorURL = links.pageUrl("errorPage", WEB);
    expect(errorURL).toBe(`${WEB}/auth/error`);
    expect(links.internalUrlFor(`${errorURL}?error=x`, API)).toBeNull();
    expect(links.pageUrl("invitation", WEB)).toBe(`${WEB}/auth/invitation`);
    expect(links.table.invitation.query).toBe("id");
  });

  test("a published request maps to its internal URL on the api origin", () => {
    expect(
      links.internalUrlFor(`${WEB}/auth/callback/apple?code=c1&state=s1`, API),
    ).toBe(`${API}/api/auth/callback/apple?code=c1&state=s1`);
    expect(links.internalUrlFor(`${WEB}/auth/nowhere`, API)).toBeNull();
    expect(links.internalUrlFor(`${WEB}/auth/callback/`, API)).toBeNull();
  });

  test.each([
    "/auth/callback/..%2F..%2Fadmin",
    "/auth/callback/x%2fy",
    "/auth/callback/x%5Cy",
    "/auth/callback/%2e%2e%2Fadmin",
  ])("a :param holding an encoded separator (%p) is not forwarded", (path) => {
    expect(links.internalUrlFor(`${WEB}${path}`, API)).toBeNull();
  });

  test("a dot segment is resolved before matching, so it cannot climb out", () => {
    expect(
      links.internalUrlFor(`${WEB}/auth/callback/%2e%2e/sign-in-link`, API),
    ).toBe(`${API}/api/auth/magic-link/verify`);
  });
});

describe("table validation", () => {
  test.each<[string, SentLinkTable, string]>([
    [
      "a published path without a leading slash",
      { a: { published: "auth/x", internal: null } },
      'Sent link "a": published path "auth/x" must start with "/".',
    ],
    [
      "an internal path without a leading slash",
      { a: { published: "/x", internal: "api/x" } },
      'Sent link "a": internal path "api/x" must start with "/".',
    ],
    [
      "two entries publishing one path",
      {
        a: { published: "/x", internal: "/api/a" },
        b: { published: "/x", internal: null },
      },
      'Sent links "a" and "b" publish overlapping paths /x and /x.',
    ],
    [
      "a forwarded :param pattern covering a page",
      {
        errorPage: { published: "/auth/error", internal: null },
        catchAll: { published: "/auth/:step", internal: "/api/auth/:step" },
      },
      'Sent links "errorPage" and "catchAll" publish overlapping paths /auth/error and /auth/:step.',
    ],
    [
      "two forwarded patterns one path can match",
      {
        a: { published: "/cb/:provider/x", internal: "/api/a/:provider" },
        b: { published: "/cb/google/:y", internal: "/api/b/:y" },
      },
      'Sent links "a" and "b" publish overlapping paths /cb/:provider/x and /cb/google/:y.',
    ],
    [
      "a :param only one side names",
      { a: { published: "/cb/:provider", internal: "/api/cb/google" } },
      'Sent link "a": /cb/:provider and /api/cb/google must name the same :params.',
    ],
    [
      "a :param named twice in one path",
      { a: { published: "/o/:id/i/:id", internal: "/api/o/:id/i/:id" } },
      'Sent link "a": /o/:id/i/:id names :id twice.',
    ],
    [
      "a page naming a :param twice",
      { a: { published: "/p/:id/:id", internal: null } },
      'Sent link "a": /p/:id/:id names :id twice.',
    ],
    [
      "differently named :params",
      { a: { published: "/cb/:id", internal: "/api/cb/:provider" } },
      "must name the same :params",
    ],
  ])("refuses %s at creation", (_case, table, message) => {
    expect(() => createSentLinks(table)).toThrow(message);
  });

  test("accepts patterns that differ in a static segment or in length", () => {
    expect(() =>
      createSentLinks({
        a: { published: "/cb/:provider", internal: "/api/cb/:provider" },
        b: { published: "/cb/:provider/done", internal: null },
        c: { published: "/other/:provider", internal: "/api/o/:provider" },
      }),
    ).not.toThrow();
  });

  test("accepts :params named on both sides in any order", () => {
    const moved = createSentLinks({
      a: { published: "/o/:org/i/:id", internal: "/api/i/:id/o/:org" },
    });
    expect(moved.internalUrlFor(`${WEB}/o/acme/i/7`, API)).toBe(
      `${API}/api/i/7/o/acme`,
    );
  });
});
