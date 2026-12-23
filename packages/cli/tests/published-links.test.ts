import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, createCtx, recordModule } from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import authModule from "../src/modules/auth";
import { ERROR_PAGE } from "../src/modules/auth/client-pages";
import {
  AUTH_MOUNT,
  oauthCallbackInternalPath,
} from "../src/modules/auth/sent-links";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import { BETTER_AUTH_URL_ENV } from "../src/modules/paths";
import sharedModule from "../src/modules/shared";

const WEB = "http://localhost:3000";
const API = "http://localhost:8080";
const SENT_LINKS_PATH = "packages/shared/sent-links/index.ts";
const PROXY_PATH = "apps/client/src/lib/sent-link-proxy.ts";
const ERROR_PAGE_PATH = "apps/client/src/app/auth/error/page.tsx";
const AUTH_CONFIG_PATH = "apps/backend/src/lib/auth.ts";
const AUTH_CLIENT_PATH = "apps/client/src/lib/auth-client.ts";

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-sent-links-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function applyAuth(
  sameOriginApiProxy: boolean,
  answers: Record<string, unknown> = {},
): Promise<void> {
  await baseModule.apply(ctx, {});
  await anbaseModule.apply(ctx, {});
  await sharedModule.apply(ctx, {});
  await dbModule.apply(ctx, {});
  await backendModule.apply(ctx, {});
  await ctx.write(
    "apps/client/package.json",
    JSON.stringify({ name: "client", scripts: {} }),
  );
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await clientModule.apply(ctx, { sameOriginApiProxy });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy,
  });
  // These tests fake the api with a fetch spy, so the forwarder sends through
  // fetch; the default node-http transport is covered in
  // sent-link-transport.test.ts.
  await authModule.apply(ctx, { sentLinkTransport: "fetch", ...answers });
}

type PublishedUrl = (
  key: string,
  internalUrl: string,
  origin: string,
) => string;
type InternalUrlFor = (requestUrl: string, apiOrigin: string) => string | null;
type PageUrl = (key: string, origin: string) => string;
type Forward = (request: Request) => Promise<Response>;

interface SentLinksModule {
  readonly publishedUrl: PublishedUrl;
  readonly internalUrlFor: InternalUrlFor;
  readonly pageUrl: PageUrl;
}

const SENT_LINKS_EXPORTS = ["publishedUrl", "internalUrlFor", "pageUrl"];

function isSentLinksModule(value: unknown): value is SentLinksModule {
  if (typeof value !== "object" || value === null) return false;
  const exports: Record<string, unknown> = { ...value };
  return SENT_LINKS_EXPORTS.every(
    (name) => typeof exports[name] === "function",
  );
}

function isProxyModule(value: unknown): value is { forwardSentLink: Forward } {
  return (
    typeof value === "object" &&
    value !== null &&
    "forwardSentLink" in value &&
    typeof value.forwardSentLink === "function"
  );
}

// The temp dir has no node_modules, so the packages the generated code
// imports are pointed at the workspace's builds.
const INSTALLED_PACKAGES = ["@anbase/sent-links", "@anbase/reverse-proxy"];

function withSpecifiers(
  source: string,
  specifiers: Readonly<Record<string, string>>,
): string {
  let resolved = source;
  for (const [from, to] of Object.entries(specifiers)) {
    resolved = resolved.replaceAll(JSON.stringify(from), JSON.stringify(to));
  }
  return resolved;
}

function installedSpecifiers(): Record<string, string> {
  return Object.fromEntries(
    INSTALLED_PACKAGES.map((name) => [
      name,
      Bun.resolveSync(name, import.meta.dir),
    ]),
  );
}

/** Writes the generated sources to real files and imports them, the way the project would run them. */
async function loadGenerated(): Promise<{
  sentLinks: SentLinksModule;
  forward: Forward;
}> {
  const installed = installedSpecifiers();
  const sentLinksFile = join(dir, "run-sent-links.ts");
  writeFileSync(
    sentLinksFile,
    withSpecifiers(await ctx.read(SENT_LINKS_PATH), installed),
  );
  const proxyFile = join(dir, "run-proxy.ts");
  writeFileSync(
    proxyFile,
    withSpecifiers(await ctx.read(PROXY_PATH), {
      ...installed,
      "@demo/shared/sent-links": sentLinksFile,
    }),
  );
  const sentLinks: unknown = await import(sentLinksFile);
  const proxy: unknown = await import(proxyFile);
  if (!isSentLinksModule(sentLinks) || !isProxyModule(proxy)) {
    throw new Error("generated sent-link sources lost their exports");
  }
  return { sentLinks, forward: proxy.forwardSentLink };
}

/** The URL better-auth 1.7.5 hands sendMagicLink (dist/plugins/magic-link/index.mjs:85-92). */
function betterAuthMagicLinkUrl(): string {
  const url = new URL(`${AUTH_MOUNT}/magic-link/verify`, API);
  url.searchParams.set("token", "tok123");
  url.searchParams.set("callbackURL", `${WEB}/dashboard`);
  return url.toString();
}

/** A Location as the browser resolves it: against the published URL it requested. */
function landing(location: string | null, requestUrl: string): URL {
  if (location === null) throw new Error("the relay dropped the Location");
  return new URL(location, requestUrl);
}

function expectOnWebOrigin(url: URL): void {
  expect(url.origin).toBe(WEB);
  expect(url.pathname.startsWith("/api")).toBe(false);
  expect(url.toString()).not.toContain(API);
}

async function relayRedirect(
  forward: Forward,
  requestUrl: string,
  location: string,
): Promise<URL> {
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status: 302, headers: { location } }),
  );
  try {
    const response = await forward(new Request(requestUrl));
    return landing(response.headers.get("location"), requestUrl);
  } finally {
    fetchSpy.mockRestore();
  }
}

describe("published auth links", () => {
  test("without the same-origin proxy nothing is published and output is unchanged", async () => {
    await applyAuth(false);
    expect(await ctx.exists(SENT_LINKS_PATH)).toBe(false);
    expect(await ctx.exists(PROXY_PATH)).toBe(false);
    expect(await ctx.exists(ERROR_PAGE_PATH)).toBe(false);
    const config = await ctx.read(AUTH_CONFIG_PATH);
    expect(config).not.toContain("publishedUrl");
    expect(config).not.toContain("onAPIError");
    expect(config).toContain(`<a href="\${url}">`);
    expect(await ctx.read(AUTH_CLIENT_PATH)).toContain(
      `
export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_API_URL ?? "${API}",
`,
    );
    expect(await ctx.read(".env.example")).not.toContain("WEB_APP_URL=");
  });

  test("the mailed magic link and the Google redirect URI carry no /api/", async () => {
    await applyAuth(true);
    const config = await ctx.read(AUTH_CONFIG_PATH);
    expect(config).toContain(
      `<a href="\${publishedUrl("magicLinkVerify", url, env.WEB_APP_URL)}">`,
    );
    expect(config).not.toContain(`<a href="\${url}">`);

    const { sentLinks } = await loadGenerated();
    const mailed = sentLinks.publishedUrl(
      "magicLinkVerify",
      betterAuthMagicLinkUrl(),
      WEB,
    );
    expect(mailed).toBe(
      `${WEB}/auth/sign-in-link?token=tok123&callbackURL=${encodeURIComponent(`${WEB}/dashboard`)}`,
    );
    expect(mailed).not.toContain("/api/");

    const redirectUri = sentLinks.publishedUrl(
      "oauthCallback",
      oauthCallbackInternalPath("google"),
      WEB,
    );
    expect(redirectUri).toBe(`${WEB}/auth/callback/google`);
    expect(redirectUri).not.toContain("/api/");
  });

  test("an unmapped key or a path outside the table throws", async () => {
    await applyAuth(true);
    const { sentLinks } = await loadGenerated();
    expect(() =>
      sentLinks.publishedUrl("passwordReset", `${API}/api/auth/reset`, WEB),
    ).toThrow('No published path for sent link "passwordReset".');
    expect(() =>
      sentLinks.publishedUrl("toString", `${API}/api/auth/reset`, WEB),
    ).toThrow("No published path");
    expect(() =>
      sentLinks.publishedUrl("magicLinkVerify", `${API}/api/auth/other`, WEB),
    ).toThrow('is not sent link "magicLinkVerify"');
  });

  test("the route handler forwards to the internal endpoint and relays status, Location and every Set-Cookie", async () => {
    await applyAuth(true);
    const { forward } = await loadGenerated();
    const upstream = new Headers({
      location: `${WEB}/dashboard`,
      "x-internal": "leak",
    });
    upstream.append("set-cookie", "better-auth.session_token=abc; Path=/");
    upstream.append("set-cookie", "better-auth.state=; Max-Age=0; Path=/");
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 302, headers: upstream }),
    );

    try {
      const response = await forward(
        new Request(`${WEB}/auth/callback/google?code=c1&state=s1`, {
          headers: { cookie: "better-auth.state=s1", host: "localhost:3000" },
        }),
      );

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [target, init] = fetchSpy.mock.calls[0] ?? [];
      expect(String(target)).toBe(
        `${API}/api/auth/callback/google?code=c1&state=s1`,
      );
      expect(init?.redirect).toBe("manual");
      expect(init?.method).toBe("GET");
      const sent = new Headers(init?.headers);
      expect(sent.get("cookie")).toBe("better-auth.state=s1");
      expect(sent.get("host")).toBeNull();

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(`${WEB}/dashboard`);
      expect(response.headers.getSetCookie()).toEqual([
        "better-auth.session_token=abc; Path=/",
        "better-auth.state=; Max-Age=0; Path=/",
      ]);
      expect(response.headers.get("x-internal")).toBeNull();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test("the sign-in link's confirm path takes only a same-origin form and sends it on as the verify GET", async () => {
    await applyAuth(true);
    const { forward } = await loadGenerated();
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: `${WEB}/dashboard` },
      }),
    );
    const confirm = (headers: Record<string, string>) =>
      forward(
        new Request(`${WEB}/auth/sign-in-link/confirm`, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            ...headers,
          },
          body: "token=tok123&callbackURL=%2Fdashboard",
        }),
      );

    try {
      // What another site's auto-submitting form sends: its own origin.
      const crossSite = await confirm({
        "sec-fetch-site": "cross-site",
        origin: "https://attacker.example",
      });
      expect(crossSite.status).toBe(403);
      expect(fetchSpy).toHaveBeenCalledTimes(0);

      // What the generated page (referrer same-origin) sends from a browser.
      const response = await confirm({
        "sec-fetch-site": "same-origin",
        origin: WEB,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [target, init] = fetchSpy.mock.calls[0] ?? [];
      expect(String(target)).toBe(
        `${API}/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fdashboard`,
      );
      expect(init?.method).toBe("GET");
      expect(response.status).toBe(302);
      expectOnWebOrigin(landing(response.headers.get("location"), WEB));
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test("a form_post callback keeps its body and an unpublished path is a 404 that never reaches the api", async () => {
    await applyAuth(true);
    const { forward } = await loadGenerated();
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 302 }),
    );

    try {
      await forward(
        new Request(`${WEB}/auth/callback/apple`, {
          method: "POST",
          body: "code=c2&state=s2",
          headers: { "content-type": "application/x-www-form-urlencoded" },
        }),
      );
      const [target, init] = fetchSpy.mock.calls[0] ?? [];
      expect(String(target)).toBe(`${API}/api/auth/callback/apple`);
      expect(init?.method).toBe("POST");
      expect(await new Response(init?.body).text()).toBe("code=c2&state=s2");

      fetchSpy.mockClear();
      const missing = await forward(new Request(`${WEB}/auth/nowhere`));
      expect(missing.status).toBe(404);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test("a HEAD probe of a mailed link is answered 204 and never reaches the api", async () => {
    await applyAuth(true);
    const { forward } = await loadGenerated();
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 302 }),
    );
    try {
      const probe = await forward(
        new Request(`${WEB}/auth/sign-in-link?token=one-time`, {
          method: "HEAD",
        }),
      );
      expect(probe.status).toBe(204);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test("the published prefix is an answer and moves the table and the catch-all together", async () => {
    await applyAuth(true, { publishedPrefix: "/account" });
    const table = await ctx.read(SENT_LINKS_PATH);
    expect(table).toContain('published: "/account/sign-in-link"');
    expect(table).toContain('published: "/account/callback/:provider"');
    expect(
      await ctx.exists("apps/client/src/app/account/[...link]/route.ts"),
    ).toBe(true);
    expect(
      await ctx.exists("apps/client/src/app/auth/[...link]/route.ts"),
    ).toBe(false);
    const shared = JSON.parse(
      await ctx.read("packages/shared/package.json"),
    ) as {
      exports: Record<string, string>;
    };
    expect(shared.exports["./sent-links"]).toBe("./sent-links/index.ts");

    const route = await ctx.read(
      "apps/client/src/app/account/[...link]/route.ts",
    );
    expect(route).toContain("export const GET = forwardSentLink;");
    expect(route).toContain("export const POST = forwardSentLink;");

    await authModule.revert?.(ctx, { publishedPrefix: "/account" });
    expect(await ctx.exists(SENT_LINKS_PATH)).toBe(false);
    expect(await ctx.exists(PROXY_PATH)).toBe(false);
    expect(
      await ctx.exists("apps/client/src/app/account/[...link]/route.ts"),
    ).toBe(false);
    const reverted = JSON.parse(
      await ctx.read("packages/shared/package.json"),
    ) as { exports: Record<string, string> };
    expect(reverted.exports["./sent-links"]).toBeUndefined();
  });

  test("a failed OAuth callback lands on the generated error page, which is never forwarded", async () => {
    await applyAuth(true);
    const config = await ctx.read(AUTH_CONFIG_PATH);
    expect(config).toContain(
      'import { pageUrl, publishedUrl } from "@demo/shared/sent-links";',
    );
    expect(config).toContain(`  trustedOrigins: config.cors.origins,
  ...authSecurity,
  onAPIError: {
    errorURL: pageUrl("errorPage", env.WEB_APP_URL),
  },
`);
    expect(await ctx.read(ERROR_PAGE_PATH)).toBe(ERROR_PAGE);
    expect(await ctx.read(SENT_LINKS_PATH)).toContain(`  errorPage: {
    published: "/auth/error",
    internal: null,
  },
`);

    const { sentLinks, forward } = await loadGenerated();
    const errorURL = sentLinks.pageUrl("errorPage", WEB);
    expect(errorURL).toBe(`${WEB}/auth/error`);
    // better-auth's /error 302s to errorURL once it is set, so a forward would loop.
    expect(sentLinks.internalUrlFor(`${errorURL}?error=x`, API)).toBeNull();
    expect(() =>
      sentLinks.publishedUrl("errorPage", `${API}/api/auth/error`, WEB),
    ).toThrow('Sent link "errorPage" is a page; use pageUrl.');
    expect(() => sentLinks.pageUrl("magicLinkVerify", WEB)).toThrow(
      'Sent link "magicLinkVerify" is forwarded, not a page.',
    );

    // A bad state: redirectOnError(errorURL, "state_mismatch") in
    // better-auth 1.7.5 dist/oauth2/state.mjs:48-60 and errors.mjs:34-38.
    const badState = await relayRedirect(
      forward,
      `${WEB}/auth/callback/google?state=forged&code=c1`,
      `${errorURL}?error=state_mismatch`,
    );
    expectOnWebOrigin(badState);
    expect(badState.pathname).toBe("/auth/error");
    expect(badState.searchParams.get("error")).toBe("state_mismatch");
  });

  // What better-auth 1.7.5 answers the relay with, built on its baseURL (the api origin).
  test.each([
    [
      "an invalid magic-link token with a relative callbackURL (plugins/magic-link/index.mjs:147-157)",
      `${WEB}/auth/sign-in-link?token=bad&callbackURL=%2Fdashboard`,
      `${API}/dashboard?error=INVALID_TOKEN`,
      `${WEB}/dashboard?error=INVALID_TOKEN`,
    ],
    [
      "a magic link sent with no callbackURL, which defaults to / (index.mjs:90)",
      `${WEB}/auth/sign-in-link?token=bad&callbackURL=%2F`,
      `${API}/?error=INVALID_TOKEN`,
      `${WEB}/?error=INVALID_TOKEN`,
    ],
    [
      "a verified magic link with a relative callbackURL (index.mjs:194)",
      `${WEB}/auth/sign-in-link?token=ok&callbackURL=%2Fdashboard`,
      `${API}/dashboard`,
      `${WEB}/dashboard`,
    ],
    [
      "a form_post callback re-issued as a GET (api/routes/callback.mjs:47)",
      `${WEB}/auth/callback/apple`,
      `${API}/api/auth/callback/apple?code=c2&state=s2`,
      `${WEB}/auth/callback/apple?code=c2&state=s2`,
    ],
    [
      "an OAuth callback whose stored callbackURL was relative (callback.mjs:252)",
      `${WEB}/auth/callback/google?code=c1&state=s1`,
      "/dashboard",
      `${WEB}/dashboard`,
    ],
  ])(
    "the relay keeps %s on the web origin",
    async (_case, request, upstream, relayed) => {
      await applyAuth(true);
      const { forward } = await loadGenerated();
      const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(null, { status: 302, headers: { location: upstream } }),
      );
      try {
        const response = await forward(new Request(request));
        expect(response.headers.get("location")).toBe(relayed);
        expectOnWebOrigin(landing(response.headers.get("location"), request));
      } finally {
        fetchSpy.mockRestore();
      }
    },
  );

  // URL parsing collapses dot segments and reads "\\" as "/", so each of these
  // would otherwise leave a pathname starting "//": a protocol-relative redirect.
  test.each([
    "/.//evil.com/x",
    "/..//evil.com",
    `${API}//evil.com`,
    `${API}/.//evil.com`,
    "/.\\\\evil.com",
    "/./\\evil.com",
    `${API}/\\\\evil.com`,
    "\\/evil.com",
    "\\\\evil.com",
    `${WEB}//evil.com`,
  ])("an upstream Location of %p stays on the web origin", async (upstream) => {
    await applyAuth(true);
    const { forward } = await loadGenerated();
    const request = `${WEB}/auth/sign-in-link?token=ok&callbackURL=%2F.%2F%2Fevil.com`;
    const landed = await relayRedirect(forward, request, upstream);
    expect(landed.origin).toBe(WEB);
    expect(landed.host).toBe("localhost:3000");
    expect(landed.pathname.startsWith("//")).toBe(false);
  });

  test("a Location on the BETTER_AUTH_URL origin moves too when it differs from the api URL the app calls", async () => {
    const PUBLIC_API = "https://api.example.test";
    process.env[BETTER_AUTH_URL_ENV] = `${PUBLIC_API}/api/auth`;
    try {
      await applyAuth(true);
      const { forward } = await loadGenerated();
      const landed = await relayRedirect(
        forward,
        `${WEB}/auth/sign-in-link?token=bad`,
        `${PUBLIC_API}/dashboard?error=INVALID_TOKEN`,
      );
      expect(landed.toString()).toBe(`${WEB}/dashboard?error=INVALID_TOKEN`);
    } finally {
      delete process.env[BETTER_AUTH_URL_ENV];
    }
  });

  test("a redirect off the api origin passes through unchanged", async () => {
    await applyAuth(true);
    const { forward } = await loadGenerated();
    const google =
      "https://accounts.google.com/o/oauth2/v2/auth?client_id=x&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fauth%2Fcallback%2Fgoogle";
    const toGoogle = await relayRedirect(
      forward,
      `${WEB}/auth/callback/google?code=c1`,
      google,
    );
    expect(toGoogle.toString()).toBe(google);
    const onWeb = await relayRedirect(
      forward,
      `${WEB}/auth/callback/google?code=c1`,
      `${WEB}/dashboard`,
    );
    expect(onWeb.toString()).toBe(`${WEB}/dashboard`);
  });

  test("proxied, the auth client calls the web origin even with no sent links", async () => {
    await applyAuth(true, { methods: ["password"] });
    expect(await ctx.exists(SENT_LINKS_PATH)).toBe(false);
    const client = await ctx.read(AUTH_CLIENT_PATH);
    expect(client).toContain(`function webOrigin(): string {
  if (typeof window !== "undefined") return window.location.origin;
  return process.env.WEB_APP_URL ?? "${WEB}";
}
`);
    expect(client).toContain("  baseURL: webOrigin(),\n");
    expect(client).not.toContain("NEXT_PUBLIC_API_URL");
    expect(client).not.toContain(API);
    expect(await ctx.read(".env.example")).toContain(`WEB_APP_URL=${WEB}\n`);
  });

  test("TRUSTED_ORIGINS defaults to the web slot's URL", async () => {
    await applyAuth(false);
    expect(await ctx.read(".env.example")).toContain(
      `TRUSTED_ORIGINS=${WEB}\n`,
    );
  });

  test("revert removes the error page with the rest of the published links", async () => {
    await applyAuth(true);
    await authModule.revert?.(ctx, {});
    expect(await ctx.exists(ERROR_PAGE_PATH)).toBe(false);
  });

  test.each([
    "auth",
    "/Auth",
    "/api/auth",
    "/auth/",
    "/api",
    "/api/links",
    "/api/auth/x",
  ])("rejects publishedPrefix %p", async (publishedPrefix) => {
    await expect(applyAuth(true, { publishedPrefix })).rejects.toThrow(
      "publishedPrefix must be a lowercase path",
    );
  });
});
