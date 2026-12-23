import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createSessionReader } from "../src/index";

type Session = { userId: string; expiresAt: string };

const SESSION_URL = "https://api.example.com/session";

function parseActiveSession(body: unknown): Session | null {
  if (body === null || typeof body !== "object" || !("session" in body)) {
    return null;
  }
  const { session } = body as { session: unknown };
  if (
    session === null ||
    typeof session !== "object" ||
    !("userId" in session) ||
    !("expiresAt" in session)
  ) {
    return null;
  }
  const { userId, expiresAt } = session as {
    userId: unknown;
    expiresAt: unknown;
  };
  if (typeof userId !== "string" || typeof expiresAt !== "string") {
    return null;
  }
  return new Date(expiresAt).getTime() > Date.now()
    ? { userId, expiresAt }
    : null;
}

let originalFetch: typeof fetch;

beforeEach(() => {
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(handler: (request: Request) => Response): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(new Request(input, init))) as unknown as typeof fetch;
}

describe("createSessionReader", () => {
  test("routes the request through an injected fetcher instead of the global fetch", async () => {
    stubFetch(() => {
      throw new Error("global fetch must not be called");
    });
    const seen: Request[] = [];
    const readSession = createSessionReader({
      sessionUrl: SESSION_URL,
      readCookieHeader: async () => "session=abc",
      parse: parseActiveSession,
      fetcher: async (input, init) => {
        seen.push(new Request(input, init));
        return Response.json({
          session: {
            userId: "u1",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
        });
      },
    });

    expect(await readSession()).toEqual(
      expect.objectContaining({ userId: "u1" }),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe(SESSION_URL);
    expect(seen[0]?.headers.get("cookie")).toBe("session=abc");
  });

  test("short-circuits on an empty cookie header, never calling fetch", async () => {
    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;

    const readSession = createSessionReader({
      sessionUrl: SESSION_URL,
      readCookieHeader: async () => "",
      parse: parseActiveSession,
    });

    expect(await readSession()).toBeNull();
    expect(fetchCalled).toBe(false);
  });

  test("treats a non-ok response as no session, not a thrown error", async () => {
    stubFetch(() => new Response(null, { status: 401 }));

    const readSession = createSessionReader({
      sessionUrl: SESSION_URL,
      readCookieHeader: async () => "session=stale",
      parse: parseActiveSession,
    });

    expect(await readSession()).toBeNull();
  });

  test("treats an ok response with a null body as no session", async () => {
    stubFetch(
      () =>
        new Response(JSON.stringify(null), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );

    const readSession = createSessionReader({
      sessionUrl: SESSION_URL,
      readCookieHeader: async () => "session=abc",
      parse: parseActiveSession,
    });

    expect(await readSession()).toBeNull();
  });

  test("gates on the parse function's own expiry check", async () => {
    stubFetch(
      () =>
        new Response(
          JSON.stringify({
            session: {
              userId: "user_1",
              expiresAt: new Date(Date.now() - 1000).toISOString(),
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );

    const readSession = createSessionReader({
      sessionUrl: SESSION_URL,
      readCookieHeader: async () => "session=expired",
      parse: parseActiveSession,
    });

    expect(await readSession()).toBeNull();
  });

  test("returns the parsed session for a valid, active cookie", async () => {
    stubFetch((request) => {
      expect(request.headers.get("cookie")).toBe("session=abc");
      return new Response(
        JSON.stringify({
          session: {
            userId: "user_1",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const readSession = createSessionReader({
      sessionUrl: SESSION_URL,
      readCookieHeader: async () => "session=abc",
      parse: parseActiveSession,
    });

    const session = await readSession();
    expect(session?.userId).toBe("user_1");
  });

  test("sends the request with no-store caching, never a stale read", async () => {
    stubFetch((request) => {
      expect(request.cache).toBe("no-store");
      return new Response(null, { status: 401 });
    });

    const readSession = createSessionReader({
      sessionUrl: SESSION_URL,
      readCookieHeader: async () => "session=abc",
      parse: parseActiveSession,
    });

    await readSession();
  });
});
