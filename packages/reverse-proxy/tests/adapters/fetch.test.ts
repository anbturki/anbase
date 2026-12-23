import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { createFetchReverseProxy } from "../../src/adapters/fetch";

let originalFetch: typeof globalThis.fetch;

beforeEach(() => {
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(response: Response) {
  const fetchMock = mock(
    async (_input?: string | URL | Request, _init?: RequestInit) => response,
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe("createFetchReverseProxy", () => {
  test("forwards to the target origin, preserving path and query", async () => {
    const fetchMock = stubFetch(new Response("ok"));

    const proxy = createFetchReverseProxy("https://backend.example");
    await proxy.forward(new Request("https://inbound.example/api?x=1"));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://backend.example/api?x=1");
  });

  test("defaults to redirect: manual, returning a 3xx as-is rather than following it", async () => {
    const redirectResponse = new Response(null, {
      status: 302,
      headers: { location: "https://backend.example/elsewhere" },
    });
    stubFetch(redirectResponse);

    const proxy = createFetchReverseProxy("https://backend.example");
    const response = await proxy.forward(
      new Request("https://inbound.example/path"),
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://backend.example/elsewhere",
    );
  });

  test("passes redirect: manual to the underlying fetch call by default", async () => {
    const fetchMock = stubFetch(new Response("ok"));

    const proxy = createFetchReverseProxy("https://backend.example");
    await proxy.forward(new Request("https://inbound.example/path"));

    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.redirect).toBe("manual");
  });

  test("redirectMode: follow passes through to the underlying fetch call", async () => {
    const fetchMock = stubFetch(new Response("ok"));

    const proxy = createFetchReverseProxy("https://backend.example", {
      redirectMode: "follow",
    });
    await proxy.forward(new Request("https://inbound.example/path"));

    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.redirect).toBe("follow");
  });

  test("resolveUrl overrides the target URL", async () => {
    const fetchMock = stubFetch(new Response("ok"));

    const proxy = createFetchReverseProxy("https://backend.example", {
      resolveUrl: () => "https://backend.example/rewritten",
    });
    await proxy.forward(new Request("https://inbound.example/path"));

    const [url] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://backend.example/rewritten");
  });

  test("never passes the original Request object to fetch", async () => {
    const fetchMock = stubFetch(new Response("ok"));

    const proxy = createFetchReverseProxy("https://backend.example");
    await proxy.forward(new Request("https://inbound.example/path"));

    const [url] = fetchMock.mock.calls[0] ?? [];
    expect(typeof url).toBe("string");
  });

  test("strips hop-by-hop headers from the backend's response before returning it", async () => {
    stubFetch(
      new Response("ok", {
        headers: {
          connection: "keep-alive",
          "keep-alive": "timeout=5",
          "content-type": "text/plain",
        },
      }),
    );

    const proxy = createFetchReverseProxy("https://backend.example");
    const response = await proxy.forward(
      new Request("https://inbound.example/path"),
    );

    expect(response.headers.get("connection")).toBeNull();
    expect(response.headers.get("keep-alive")).toBeNull();
    expect(response.headers.get("content-type")).toBe("text/plain");
  });
});
