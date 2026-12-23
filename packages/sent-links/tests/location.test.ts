import { describe, expect, test } from "bun:test";
import {
  createSentLinkForwarder,
  SENT_LINK_LOCATION_MODE,
  type SentLinkLocationMode,
} from "../src";
import { API, links, recordingProxy, redirectTo, WEB } from "./fixtures";

async function relay(
  requestUrl: string,
  location: string,
  mode?: SentLinkLocationMode,
  extraApiOrigins?: readonly string[],
): Promise<string | null> {
  const forward = createSentLinkForwarder(links, {
    proxy: recordingProxy(redirectTo(location)),
    apiOrigin: API,
    extraApiOrigins,
    location: mode,
  });
  const response = await forward(new Request(requestUrl));
  return response.headers.get("location");
}

function landing(location: string | null, requestUrl: string): URL {
  if (location === null) throw new Error("the relay dropped the Location");
  return new URL(location, requestUrl);
}

describe(`${SENT_LINK_LOCATION_MODE.rewriteToWeb} (the default)`, () => {
  test.each([
    [
      "an invalid magic-link token with a relative callbackURL",
      `${WEB}/auth/sign-in-link?token=bad&callbackURL=%2Fdashboard`,
      `${API}/dashboard?error=INVALID_TOKEN`,
      `${WEB}/dashboard?error=INVALID_TOKEN`,
    ],
    [
      "a magic link with no callbackURL",
      `${WEB}/auth/sign-in-link?token=bad&callbackURL=%2F`,
      `${API}/?error=INVALID_TOKEN`,
      `${WEB}/?error=INVALID_TOKEN`,
    ],
    [
      "a form_post callback re-issued as a GET, onto its published path",
      `${WEB}/auth/callback/apple`,
      `${API}/api/auth/callback/apple?code=c2&state=s2`,
      `${WEB}/auth/callback/apple?code=c2&state=s2`,
    ],
    [
      "a relative Location",
      `${WEB}/auth/callback/google?code=c1&state=s1`,
      "/dashboard#top",
      `${WEB}/dashboard#top`,
    ],
    [
      "a query-only Location, resolved against the internal URL it answered",
      `${WEB}/auth/sign-in-link?token=bad`,
      "?error=x",
      `${WEB}/auth/sign-in-link?error=x`,
    ],
    [
      "a path-relative Location on a :param entry",
      `${WEB}/auth/callback/google?code=c1`,
      "apple?code=c2",
      `${WEB}/auth/callback/apple?code=c2`,
    ],
  ])(
    "keeps %s on the web origin",
    async (_case, request, upstream, relayed) => {
      const location = await relay(request, upstream);
      expect(location).toBe(relayed);
      const landed = landing(location, request);
      expect(landed.origin).toBe(WEB);
      expect(landed.pathname.startsWith("/api")).toBe(false);
    },
  );

  // URL parsing collapses dot segments and reads "\" as "/", so each of these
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
    const request = `${WEB}/auth/sign-in-link?token=ok&callbackURL=%2F.%2F%2Fevil.com`;
    const landed = landing(await relay(request, upstream), request);
    expect(landed.origin).toBe(WEB);
    expect(landed.pathname.startsWith("//")).toBe(false);
  });

  test("a Location on an extra api origin moves too; an api URL with a path counts by its origin", async () => {
    const publicApi = "https://api.example.test";
    const request = `${WEB}/auth/sign-in-link?token=bad`;
    const location = await relay(
      request,
      `${publicApi}/dashboard?error=INVALID_TOKEN`,
      undefined,
      [`${publicApi}/api/auth`],
    );
    expect(location).toBe(`${WEB}/dashboard?error=INVALID_TOKEN`);
  });

  test("a redirect off every api origin passes through unchanged", async () => {
    const google =
      "https://accounts.google.com/o/oauth2/v2/auth?client_id=x&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fauth%2Fcallback%2Fgoogle";
    const request = `${WEB}/auth/callback/google?code=c1`;
    expect(await relay(request, google)).toBe(google);
    expect(await relay(request, `${WEB}/dashboard`)).toBe(`${WEB}/dashboard`);
  });
});

describe(SENT_LINK_LOCATION_MODE.passThrough, () => {
  test.each([
    `${API}/dashboard?error=INVALID_TOKEN`,
    `${API}/api/auth/callback/apple?code=c2`,
    "/dashboard",
    "https://accounts.google.com/o/oauth2/v2/auth",
  ])("relays %p exactly as the api sent it", async (upstream) => {
    const location = await relay(
      `${WEB}/auth/sign-in-link?token=t`,
      upstream,
      SENT_LINK_LOCATION_MODE.passThrough,
    );
    expect(location).toBe(upstream);
  });
});
