import { describe, expect, test } from "bun:test";
import { ApiError } from "../src/response-unwrap-port";
import {
  COOKIE_FORWARDING_FETCHER_DEFAULTS,
  cookieForwardingFetcher,
  isServerFetchErrorCode,
  SERVER_FETCH_ERROR_CODES,
} from "../src/server";

interface SentRequest {
  url: string;
  init: RequestInit | undefined;
}

function recordingFetch(response: () => Response) {
  const sent: SentRequest[] = [];
  const send = async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), init });
    return response();
  };
  return { sent, send: send as typeof fetch };
}

function headerOf(
  request: SentRequest | undefined,
  name: string,
): string | null {
  return new Headers(request?.init?.headers).get(name);
}

describe("cookieForwardingFetcher", () => {
  test("GETs the path on the origin with the cookie header, no-store, and parses JSON", async () => {
    const { sent, send } = recordingFetch(() => Response.json({ id: "u1" }));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: async () => "session=abc",
      fetch: send,
    });

    const body = await fetcher.fetch("/api/me?x=1");

    expect(body).toEqual({ id: "u1" });
    expect(sent[0]?.url).toBe("https://example.com/api/me?x=1");
    expect(sent[0]?.init?.method).toBe("GET");
    expect(sent[0]?.init?.cache).toBe(COOKIE_FORWARDING_FETCHER_DEFAULTS.cache);
    expect(COOKIE_FORWARDING_FETCHER_DEFAULTS.cache).toBe("no-store");
    expect(headerOf(sent[0], "cookie")).toBe("session=abc");
    expect(headerOf(sent[0], "accept")).toBe("application/json");
    expect(sent[0]?.init?.redirect).toBe("manual");
    expect(sent[0]?.init?.signal).toBeUndefined();
  });

  test("a redirect is not followed and fails like any non-2xx answer", async () => {
    const { send } = recordingFetch(
      () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://evil.example/" },
        }),
    );
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => "session=abc",
      fetch: send,
    });

    const failure = await fetcher
      .fetch("/api/me")
      .catch((error: unknown) => error);

    expect((failure as ApiError).status).toBe(302);
  });

  test("timeoutMs passes an abort signal", async () => {
    const { sent, send } = recordingFetch(() => Response.json(null));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => undefined,
      timeoutMs: 5_000,
      fetch: send,
    });

    await fetcher.fetch("/api/me");

    expect(sent[0]?.init?.signal).toBeInstanceOf(AbortSignal);
    expect(sent[0]?.init?.signal?.aborted).toBe(false);
  });

  test("sends no cookie header when there is none", async () => {
    const { sent, send } = recordingFetch(() => Response.json(null));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => "",
      fetch: send,
    });

    await fetcher.fetch("/api/me");

    expect(headerOf(sent[0], "cookie")).toBeNull();
  });

  test("takes another cache mode", async () => {
    const { sent, send } = recordingFetch(() => Response.json(null));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => undefined,
      cache: "no-cache",
      fetch: send,
    });

    await fetcher.fetch("/api/me");

    expect(sent[0]?.init?.cache).toBe("no-cache");
  });

  test.each([
    "//evil.example/steal",
    "https://evil.example/steal",
    "http://example.com/api",
  ])(
    "refuses %s, which leaves the origin, before sending anything",
    async (path) => {
      const { sent, send } = recordingFetch(() => Response.json(null));
      const fetcher = cookieForwardingFetcher({
        origin: "https://example.com",
        readCookieHeader: () => "session=abc",
        fetch: send,
      });

      const failure = await fetcher
        .fetch(path)
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(ApiError);
      expect((failure as ApiError).code).toBe(
        SERVER_FETCH_ERROR_CODES.crossOrigin,
      );
      expect(sent).toEqual([]);
    },
  );

  test("throws an ApiError with the status on a non-2xx answer", async () => {
    const { send } = recordingFetch(
      () => new Response("nope", { status: 401 }),
    );
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => undefined,
      fetch: send,
    });

    const failure = await fetcher
      .fetch("/api/me")
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(401);
    expect((failure as ApiError).code).toBe(SERVER_FETCH_ERROR_CODES.status);
  });

  test.each([
    "https://example.com/api",
    "not a url",
    "example.com",
    "ftp://example.com",
    "https://user:pass@example.com",
  ])("refuses %s as an origin at construction", (origin) => {
    const build = () =>
      cookieForwardingFetcher({ origin, readCookieHeader: () => undefined });

    expect(build).toThrow(ApiError);
    try {
      build();
      throw new Error("expected build() to throw");
    } catch (error) {
      expect((error as ApiError).code).toBe(
        SERVER_FETCH_ERROR_CODES.invalidOrigin,
      );
    }
  });

  test("rejects a timeout with a stable code", async () => {
    const send = (async () => {
      throw new DOMException("timed out", "TimeoutError");
    }) as unknown as typeof fetch;
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => undefined,
      fetch: send,
    });

    const failure = await fetcher
      .fetch("/api/me")
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe(SERVER_FETCH_ERROR_CODES.timeout);
  });

  test("rejects a network failure with a stable code", async () => {
    const send = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => undefined,
      fetch: send,
    });

    const failure = await fetcher
      .fetch("/api/me")
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe(SERVER_FETCH_ERROR_CODES.network);
  });

  test("a body that fails to parse gets a stable code", async () => {
    const { send } = recordingFetch(() => new Response(null, { status: 204 }));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => undefined,
      fetch: send,
    });

    const failure = await fetcher
      .fetch("/api/me")
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe(
      SERVER_FETCH_ERROR_CODES.invalidBody,
    );
  });

  test("a custom parse replaces response.json()", async () => {
    const { send } = recordingFetch(() => new Response("plain text"));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => undefined,
      fetch: send,
      parse: (response) => response.text(),
    });

    expect(await fetcher.fetch("/api/me")).toBe("plain text");
  });

  test("extra headers are sent, and the cookie header wins over the same name", async () => {
    const { sent, send } = recordingFetch(() => Response.json(null));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => "session=abc",
      fetch: send,
      headers: { "x-request-id": "r1", cookie: "stale=1" },
    });

    await fetcher.fetch("/api/me");

    expect(headerOf(sent[0], "x-request-id")).toBe("r1");
    expect(headerOf(sent[0], "cookie")).toBe("session=abc");
  });

  test("cookieNames forwards only the allowed cookies", async () => {
    const { sent, send } = recordingFetch(() => Response.json(null));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com",
      readCookieHeader: () => "session=abc; ga=xyz",
      fetch: send,
      cookieNames: ["session"],
    });

    await fetcher.fetch("/api/me");

    expect(headerOf(sent[0], "cookie")).toBe("session=abc");
  });

  test("accepts an origin with a trailing slash", async () => {
    const { sent, send } = recordingFetch(() => Response.json(null));
    const fetcher = cookieForwardingFetcher({
      origin: "https://example.com/",
      readCookieHeader: () => undefined,
      fetch: send,
    });

    await fetcher.fetch("api/me");

    expect(sent[0]?.url).toBe("https://example.com/api/me");
  });
});

describe("isServerFetchErrorCode", () => {
  test("recognizes a known code and rejects everything else", () => {
    expect(isServerFetchErrorCode(SERVER_FETCH_ERROR_CODES.timeout)).toBe(true);
    expect(isServerFetchErrorCode("SOMETHING_ELSE")).toBe(false);
    expect(isServerFetchErrorCode(undefined)).toBe(false);
  });
});
