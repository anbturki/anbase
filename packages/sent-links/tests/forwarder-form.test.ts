import { describe, expect, test } from "bun:test";
import {
  createSentLinkForwarder,
  createSentLinks,
  FORM_REFUSAL,
  SENT_LINK_FORWARD,
  validateSentLinkTable,
} from "../src";
import { API, COOKIES, recordingProxy, upstreamHeaders, WEB } from "./fixtures";

const TABLE = {
  magicLinkVerify: {
    published: "/auth/sign-in-link",
    internal: "/api/auth/magic-link/verify",
  },
  magicLinkConfirm: {
    published: "/auth/sign-in-link/confirm",
    internal: "/api/auth/magic-link/verify",
    forward: SENT_LINK_FORWARD.formAsQuery,
  },
} as const;

const links = createSentLinks(TABLE);
const CONFIRM = `${WEB}/auth/sign-in-link/confirm`;
const FORM = "token=t1&callbackURL=%2Fdashboard";
const FORM_TYPE = "application/x-www-form-urlencoded";

function confirm(headers: Record<string, string>, body = FORM): Request {
  return new Request(CONFIRM, {
    method: "POST",
    headers: { "content-type": FORM_TYPE, ...headers },
    body,
  });
}

function forwarder(maxFormBytes?: number) {
  const proxy = recordingProxy(
    () => new Response(null, { status: 302, headers: upstreamHeaders() }),
  );
  const forward = createSentLinkForwarder(links, {
    proxy,
    apiOrigin: API,
    maxFormBytes,
  });
  return { proxy, forward };
}

describe("a form-as-query entry", () => {
  test("sends a same-origin form on as a GET with its fields as the query, relaying cookies and Location", async () => {
    const { proxy, forward } = forwarder();
    const response = await forward(
      confirm({ "sec-fetch-site": "same-origin", cookie: "a=1" }),
    );
    const [sent] = proxy.forwarded;
    expect(sent?.method).toBe("GET");
    expect(sent?.url).toBe(
      `${API}/api/auth/magic-link/verify?token=t1&callbackURL=%2Fdashboard`,
    );
    expect(sent?.headers.get("cookie")).toBe("a=1");
    expect(sent?.headers.get("content-type")).toBeNull();
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${WEB}/dashboard`);
    expect(response.headers.getSetCookie()).toEqual(COOKIES);
  });

  test("accepts a matching Origin when the browser sends no Fetch Metadata", async () => {
    const { proxy, forward } = forwarder();
    const response = await forward(confirm({ origin: WEB }));
    expect(response.status).toBe(302);
    expect(proxy.forwarded).toHaveLength(1);
  });

  test("refuses a cross-site post, a foreign Origin, or one with neither header, without forwarding", async () => {
    const { proxy, forward } = forwarder();
    const cases: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site", origin: WEB },
      { "sec-fetch-site": "same-site" },
      { origin: "https://evil.example" },
      {},
    ];
    for (const headers of cases) {
      expect((await forward(confirm(headers))).status).toBe(403);
    }
    expect(proxy.forwarded).toHaveLength(0);
    // The first case with only Sec-Fetch-Site changed to same-origin goes
    // through, so that case's refusal comes from the site check alone.
    const sameOrigin = await forward(
      confirm({ "sec-fetch-site": "same-origin", origin: WEB }),
    );
    expect(sameOrigin.status).toBe(302);
    expect(proxy.forwarded).toHaveLength(1);
  });

  test("a GET is a 405 naming POST, a HEAD is a probe, and neither spends the token", async () => {
    const { proxy, forward } = forwarder();
    const get = await forward(new Request(`${CONFIRM}?token=t1`));
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST, HEAD");
    const head = await forward(new Request(CONFIRM, { method: "HEAD" }));
    expect(head.status).toBe(204);
    expect(proxy.forwarded).toHaveLength(0);
  });

  test("refuses a body that is not an urlencoded form, or one over maxFormBytes", async () => {
    const { proxy, forward } = forwarder(16);
    const json = await forward(
      new Request(CONFIRM, {
        method: "POST",
        headers: { "content-type": "application/json", origin: WEB },
        body: "{}",
      }),
    );
    expect(json.status).toBe(415);
    const large = await forward(confirm({ origin: WEB }, "x".repeat(17)));
    expect(large.status).toBe(413);
    const fits = await forward(confirm({ origin: WEB }, "token=t1"));
    expect(fits.status).toBe(302);
    expect(proxy.forwarded).toHaveLength(1);
  });

  test("the byte limit counts the streamed body, not a declared or missing Content-Length", async () => {
    const { proxy, forward } = forwarder(16);
    const streamed = (chunks: string[], length?: string) => {
      const headers = new Headers({ "content-type": FORM_TYPE, origin: WEB });
      if (length !== undefined) headers.set("content-length", length);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) {
            controller.enqueue(new TextEncoder().encode(chunk));
          }
          controller.close();
        },
      });
      return forward(new Request(CONFIRM, { method: "POST", headers, body }));
    };
    expect((await streamed(["token=", "x".repeat(11)])).status).toBe(413);
    expect((await streamed(["token=", "x".repeat(11)], "3")).status).toBe(413);
    // "é" is two bytes in UTF-8: nine of them are 18 bytes, over 16.
    expect((await streamed(["é".repeat(9)])).status).toBe(413);
    expect((await streamed(["é".repeat(8)])).status).toBe(302);
    expect(proxy.forwarded).toHaveLength(1);
  });

  test("the media type compares case-insensitively and ignores its parameters", async () => {
    const { proxy, forward } = forwarder();
    const response = await forward(
      confirm({
        origin: WEB,
        "content-type": "Application/X-WWW-Form-Urlencoded; charset=UTF-8",
      }),
    );
    expect(response.status).toBe(302);
    expect(proxy.forwarded[0]?.url).toContain("token=t1");
  });

  test("an Origin of null, which a no-referrer page sends, is refused", async () => {
    const { proxy, forward } = forwarder();
    expect((await forward(confirm({ origin: "null" }))).status).toBe(403);
    expect(proxy.forwarded).toHaveLength(0);
  });

  test("the plain entry beside it still forwards its GET as requested", async () => {
    const { proxy, forward } = forwarder();
    await forward(new Request(`${WEB}/auth/sign-in-link?token=t2`));
    expect(proxy.forwarded[0]?.url).toBe(
      `${API}/api/auth/magic-link/verify?token=t2`,
    );
  });

  test("targetFor names the entry's forward mode", () => {
    expect(links.targetFor(CONFIRM, API)?.forward).toBe("form-as-query");
    expect(links.targetFor(`${WEB}/auth/sign-in-link`, API)?.forward).toBe(
      "as-requested",
    );
  });

  test("the table refuses a forward mode on a page or an unknown one", () => {
    expect(() =>
      validateSentLinkTable({
        page: {
          published: "/p",
          internal: null,
          forward: SENT_LINK_FORWARD.formAsQuery,
        },
      }),
    ).toThrow('Sent link "page" is a page, so it takes no forward mode');
    const unknown = JSON.parse(
      '{"x":{"published":"/x","internal":"/y","forward":"sideways"}}',
    );
    expect(() => validateSentLinkTable(unknown)).toThrow(
      'forward must be one of as-requested, form-as-query, not "sideways"',
    );
  });

  test("maxFormBytes must be a positive whole number", () => {
    expect(() => forwarder(0)).toThrow("maxFormBytes must be a positive");
  });
});

describe("onRefusedForm", () => {
  test("answers each refusal with its reason, in place of the default status", async () => {
    const reasons: string[] = [];
    const proxy = recordingProxy(() => new Response(null, { status: 302 }));
    const forward = createSentLinkForwarder(links, {
      proxy,
      apiOrigin: API,
      maxFormBytes: 8,
      onRefusedForm: (_request, reason) => {
        reasons.push(reason);
        return new Response(null, { status: 400 });
      },
    });
    const statuses = [
      await forward(confirm({ "sec-fetch-site": "cross-site" })),
      await forward(
        confirm({
          "sec-fetch-site": "same-origin",
          "content-type": "text/plain",
        }),
      ),
      await forward(confirm({ "sec-fetch-site": "same-origin" })),
    ].map((response) => response.status);
    expect({ statuses, reasons, forwarded: proxy.forwarded.length }).toEqual({
      statuses: [400, 400, 400],
      reasons: [
        FORM_REFUSAL.crossSite,
        FORM_REFUSAL.unsupportedType,
        FORM_REFUSAL.tooLarge,
      ],
      forwarded: 0,
    });
  });
});
