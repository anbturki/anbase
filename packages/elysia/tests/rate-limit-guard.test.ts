import { describe, expect, test } from "bun:test";
import { createLogger } from "@anbase/logger";
import { memoryRateLimiter } from "@anbase/rate-limit";
import type { Server } from "bun";
import { Elysia } from "elysia";
import { errorPlugin } from "../src/error-plugin";
import type { RateLimitErrorPort } from "../src/rate-limit-errors";
import { defaultClientKey, rateLimitGuard } from "../src/rate-limit-guard";
import { requestIdPlugin } from "../src/request-id-plugin";

function silentLogger() {
  return createLogger({ name: "test", level: "silent" });
}

function fakeServer(ip: string | undefined): Server<unknown> {
  return {
    requestIP: () =>
      ip ? { address: ip, port: 0, family: "IPv4" as const } : null,
  } as unknown as Server<unknown>;
}

function withUser(id: string): Request {
  return new Request("http://localhost/ping", { headers: { "x-user-id": id } });
}

describe("rateLimitGuard", () => {
  test("admits requests under the limit and denies with 429 once it's hit", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 2, windowMs: 60_000 }),
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: { key: "ping", subject: { by: "caller" } },
      });

    const first = await app.handle(new Request("http://localhost/ping"));
    const second = await app.handle(new Request("http://localhost/ping"));
    const third = await app.handle(new Request("http://localhost/ping"));

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    const body = (await third.json()) as { code: string };
    expect(body.code).toBe("rate_limited");
  });

  test("awaits a limiter that answers asynchronously, as a shared store does", async () => {
    let handlerRan = false;
    const slowBlockingLimiter = {
      kind: "memory" as const,
      admit: async () => {
        await Bun.sleep(5);
        return { allowed: false as const, retryAfterMs: 1000 };
      },
      reset: async () => {},
    };
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimitGuard(slowBlockingLimiter))
      .get(
        "/ping",
        () => {
          handlerRan = true;
          return "pong";
        },
        { rateLimit: { key: "ping", subject: { by: "caller" } } },
      );

    const response = await app.handle(new Request("http://localhost/ping"));
    expect(response.status).toBe(429);
    expect(handlerRan).toBe(false);
  });

  test("namespaces by key so two guarded routes don't share a bucket", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/a", () => "a", {
        rateLimit: { key: "a", subject: { by: "caller" } },
      })
      .get("/b", () => "b", {
        rateLimit: { key: "b", subject: { by: "caller" } },
      });

    const a = await app.handle(new Request("http://localhost/a"));
    const b = await app.handle(new Request("http://localhost/b"));

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
  });

  test("a key subject buckets per extracted value, not per caller", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: {
          key: "ping",
          subject: {
            by: "key",
            from: (request) => request.headers.get("x-user-id") ?? undefined,
          },
        },
      });

    expect((await app.handle(withUser("a"))).status).toBe(200);
    expect((await app.handle(withUser("a"))).status).toBe(429);
    expect((await app.handle(withUser("b"))).status).toBe(200);
  });

  test("an unattributable request falls to one shared bucket, never the caller", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: {
          key: "ping",
          subject: {
            by: "key",
            from: (request) => request.headers.get("x-user-id") ?? undefined,
          },
        },
      });

    // Different callers, no attributing header: falling back to the caller
    // would hand each of them a fresh bucket, which under the Workers adapter
    // means a client-settable header defeats the limiter entirely.
    const first = await app.handle(
      new Request("http://localhost/ping", {
        headers: { "cf-connecting-ip": "1.1.1.1" },
      }),
    );
    const second = await app.handle(
      new Request("http://localhost/ping", {
        headers: { "cf-connecting-ip": "2.2.2.2" },
      }),
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
  });

  test("a blank extracted subject lands in the unattributed bucket, not its own", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    let subjectValue = "";
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: {
          key: "ping",
          subject: { by: "key", from: () => subjectValue },
        },
      });

    // Whitespace variants must not each get their own bucket. Driven from the
    // extractor rather than a header, deliberately: Headers normalises a
    // whitespace-only value to "", so a header-driven version of this test
    // passes against the unfixed code and proves nothing.
    const statuses: number[] = [];
    for (const value of ["  ", "\t", "\n"]) {
      subjectValue = value;
      statuses.push(
        (await app.handle(new Request("http://localhost/ping"))).status,
      );
    }

    expect(statuses).toEqual([200, 429, 429]);
  });

  test("a blank subject shares the bucket with an absent one", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: {
          key: "ping",
          subject: {
            by: "key",
            from: (request) => request.headers.get("x-account") ?? undefined,
          },
        },
      });

    const absent = await app.handle(new Request("http://localhost/ping"));
    const blank = await app.handle(
      new Request("http://localhost/ping", { headers: { "x-account": "  " } }),
    );

    expect(absent.status).toBe(200);
    expect(blank.status).toBe(429);
  });

  test("the unattributed bucket is per key, so two routes don't throttle each other", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    const unattributable = {
      by: "key",
      from: () => undefined,
    } as const;
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/a", () => "a", {
        rateLimit: { key: "a", subject: unattributable },
      })
      .get("/b", () => "b", {
        rateLimit: { key: "b", subject: unattributable },
      });

    expect((await app.handle(new Request("http://localhost/a"))).status).toBe(
      200,
    );
    expect((await app.handle(new Request("http://localhost/b"))).status).toBe(
      200,
    );
  });
});

class CallerRateLimited extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super("slow down");
    this.retryAfterMs = retryAfterMs;
  }
}

const callerErrors: RateLimitErrorPort = {
  rejected: (retryAfterMs) => new CallerRateLimited(retryAfterMs),
};

describe("bucket namespacing", () => {
  test("a colon in the route key cannot reach another route's bucket", async () => {
    // route "otp" + caller "2001:db8::1" and route "otp:2001" + caller
    // "db8::1" both flatten to "otp:2001:db8::1" under a plain join, so one
    // route's traffic spends the other's budget.
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/a", () => "a", {
        rateLimit: {
          key: "otp",
          subject: { by: "key", from: () => "2001:db8::1" },
        },
      })
      .get("/b", () => "b", {
        rateLimit: {
          key: "otp:2001",
          subject: { by: "key", from: () => "db8::1" },
        },
      });

    expect((await app.handle(new Request("http://localhost/a"))).status).toBe(
      200,
    );
    expect((await app.handle(new Request("http://localhost/b"))).status).toBe(
      200,
    );
  });

  test("a caller-supplied subject cannot forge another subject's bucket", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: {
          key: "ping",
          subject: {
            by: "key",
            from: (request) => request.headers.get("x-account") ?? undefined,
          },
        },
      });

    const asAccount = (value: string) =>
      new Request("http://localhost/ping", { headers: { "x-account": value } });

    // "a:b" must not collapse onto the same bucket as the escaped form.
    expect((await app.handle(asAccount("a:b"))).status).toBe(200);
    expect((await app.handle(asAccount("a%3Ab"))).status).toBe(200);
  });
});

describe("error taxonomy", () => {
  test("an injected port decides what the guard throws", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
      { errors: callerErrors },
    );
    let caught: unknown;
    const app = new Elysia()
      .onError({ as: "global" }, ({ error }) => {
        caught = error;
        return new Response("handled", { status: 429 });
      })
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: { key: "ping", subject: { by: "caller" } },
      });

    await app.handle(new Request("http://localhost/ping"));
    const denied = await app.handle(new Request("http://localhost/ping"));

    expect(denied.status).toBe(429);
    expect(caught).toBeInstanceOf(CallerRateLimited);
    expect((caught as CallerRateLimited).retryAfterMs).toBeGreaterThan(0);
  });

  test("guards on separate sub-instances keep their own taxonomies", async () => {
    const limiter = memoryRateLimiter({ limit: 1, windowMs: 60_000 });
    const thrown: unknown[] = [];
    const app = new Elysia()
      .onError({ as: "global" }, ({ error }) => {
        thrown.push(error);
        return new Response("handled", { status: 429 });
      })
      .use(
        new Elysia().use(rateLimitGuard(limiter)).get("/anbase", () => "ok", {
          rateLimit: { key: "anbase", subject: { by: "caller" } },
        }),
      )
      .use(
        new Elysia()
          .use(rateLimitGuard(limiter, { errors: callerErrors }))
          .get("/custom", () => "ok", {
            rateLimit: { key: "custom", subject: { by: "caller" } },
          }),
      );

    await app.handle(new Request("http://localhost/anbase"));
    await app.handle(new Request("http://localhost/anbase"));
    await app.handle(new Request("http://localhost/custom"));
    await app.handle(new Request("http://localhost/custom"));

    expect(thrown).toHaveLength(2);
    expect(thrown[0]).not.toBeInstanceOf(CallerRateLimited);
    expect(thrown[1]).toBeInstanceOf(CallerRateLimited);
  });
});

describe("mount shape", () => {
  // Structural, not `Elysia`: a mounted macro widens the instance's type
  // parameters, so a bare `Elysia` annotation rejects the very apps under test.
  type Handles = { handle(request: Request): Promise<Response> };

  const statusesFor = async (app: Handles, path: string) => {
    const out: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      out.push(
        (await app.handle(new Request(`http://localhost${path}`))).status,
      );
    }
    return out;
  };

  const tight = () => memoryRateLimiter({ limit: 1, windowMs: 60_000 });
  const loose = () => memoryRateLimiter({ limit: 5, windowMs: 60_000 });

  test("sub-instances keep two limiters independent", async () => {
    const app = new Elysia()
      .use(
        new Elysia().use(rateLimitGuard(tight())).get("/a", () => "a", {
          rateLimit: { key: "a", subject: { by: "caller" } },
        }),
      )
      .use(
        new Elysia().use(rateLimitGuard(loose())).get("/b", () => "b", {
          rateLimit: { key: "b", subject: { by: "caller" } },
        }),
      );

    expect(await statusesFor(app, "/a")).toEqual([200, 429, 429]);
  });

  test("two guards on ONE instance collapse onto the later limiter", async () => {
    // Not a wish, a warning: `.macro()` registers by name on the instance, so
    // the second guard silently rebinds /a's limit from 1 to 5. The seed does
    // not prevent this - only mounting on separate sub-instances does. A
    // consumer wiring two differently-configured limiters needs to know which
    // shape it picked.
    const app = new Elysia()
      .use(rateLimitGuard(tight()))
      .use(rateLimitGuard(loose()))
      .get("/a", () => "a", {
        rateLimit: { key: "a", subject: { by: "caller" } },
      })
      .get("/b", () => "b", {
        rateLimit: { key: "b", subject: { by: "caller" } },
      });

    expect(await statusesFor(app, "/a")).toEqual([200, 200, 200]);
  });
});

describe("composing a custom taxonomy with this package's errorPlugin", () => {
  test("an unclassified rejection answers 500 and is logged as a server fault", async () => {
    // The pairing constraint, pinned so it cannot change silently: errorPlugin
    // maps anything that is not an @anbase/errors AppError to 500 and logs it
    // (statusFor, error-body.ts). So injecting a foreign taxonomy alongside
    // this package's own handler turns every rate-limit rejection into a 500
    // plus a stack trace - which hands a caller control of error-log volume.
    // Inject `errors` only when you also own the onError that understands it.
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
      { errors: callerErrors },
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: { key: "ping", subject: { by: "caller" } },
      });

    await app.handle(new Request("http://localhost/ping"));
    const denied = await app.handle(new Request("http://localhost/ping"));

    expect(denied.status).toBe(500);
  });

  test("the default taxonomy answers 429 through the same handler", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: { key: "ping", subject: { by: "caller" } },
      });

    await app.handle(new Request("http://localhost/ping"));
    const denied = await app.handle(new Request("http://localhost/ping"));

    expect(denied.status).toBe(429);
  });
});

describe("resolveClientKey", () => {
  test("overrides defaultClientKey entirely for the caller subject", async () => {
    // A container/reverse-proxy consumer needs header-only resolution even
    // when Elysia binds a real `server` - proving the override decides,
    // not `defaultClientKey`'s own socket-first precedence.
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
      {
        resolveClientKey: (request) =>
          request.headers.get("x-custom-key") ?? "fallback",
      },
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: { key: "ping", subject: { by: "caller" } },
      });

    const asCustomKey = (value: string) =>
      new Request("http://localhost/ping", {
        headers: { "x-custom-key": value },
      });

    expect((await app.handle(asCustomKey("a"))).status).toBe(200);
    expect((await app.handle(asCustomKey("a"))).status).toBe(429);
    expect((await app.handle(asCustomKey("b"))).status).toBe(200);
  });

  test("the documented header-only escape hatch composes with defaultClientKey", async () => {
    const rateLimit = rateLimitGuard(
      memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
      {
        resolveClientKey: (request, _server, trustedHeaders) =>
          defaultClientKey(request, null, trustedHeaders),
      },
    );
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(rateLimit)
      .get("/ping", () => "pong", {
        rateLimit: { key: "ping", subject: { by: "caller" } },
      });

    const asIp = (ip: string) =>
      new Request("http://localhost/ping", {
        headers: { "cf-connecting-ip": ip },
      });

    expect((await app.handle(asIp("1.1.1.1"))).status).toBe(200);
    expect((await app.handle(asIp("1.1.1.1"))).status).toBe(429);
    expect((await app.handle(asIp("2.2.2.2"))).status).toBe(200);
  });
});

describe("defaultClientKey", () => {
  test("prefers server.requestIP over x-forwarded-for when both are present", () => {
    const request = new Request("http://localhost/", {
      headers: { "x-forwarded-for": "9.9.9.9" },
    });
    expect(defaultClientKey(request, fakeServer("1.2.3.4"))).toBe("1.2.3.4");
  });

  test("prefers server.requestIP over cf-connecting-ip when both are present", () => {
    const request = new Request("http://localhost/", {
      headers: { "cf-connecting-ip": "9.9.9.9" },
    });
    expect(defaultClientKey(request, fakeServer("1.2.3.4"))).toBe("1.2.3.4");
  });

  test("prefers cf-connecting-ip over x-forwarded-for when there's no live server", () => {
    const request = new Request("http://localhost/", {
      headers: {
        "cf-connecting-ip": "1.2.3.4",
        "x-forwarded-for": "9.9.9.9, 8.8.8.8",
      },
    });
    expect(defaultClientKey(request, null)).toBe("1.2.3.4");
  });

  test("ignores x-forwarded-for by default, since nothing trusted wrote it", () => {
    // Cloudflare synthesises x-forwarded-for from cf-connecting-ip when it is
    // absent, so a request that reaches here carrying only x-forwarded-for
    // never passed an edge and its left-most entry is caller-supplied. Trusting
    // it is the rate-limiter bypass MDN and express-rate-limit both call out.
    const request = new Request("http://localhost/", {
      headers: { "x-forwarded-for": "9.9.9.9, 8.8.8.8" },
    });
    expect(defaultClientKey(request, null)).toBe("unknown");
  });

  test("takes x-forwarded-for only when a consumer names it as trusted", () => {
    const request = new Request("http://localhost/", {
      headers: { "x-forwarded-for": "9.9.9.9, 8.8.8.8" },
    });
    expect(defaultClientKey(request, null, ["x-forwarded-for"])).toBe(
      "9.9.9.9",
    );
  });

  test("skips a trusted header that is present but blank", () => {
    const request = new Request("http://localhost/", {
      headers: { "cf-connecting-ip": "   " },
    });
    expect(defaultClientKey(request, null)).toBe("unknown");
  });

  test("falls back to 'unknown' when neither is available", () => {
    const request = new Request("http://localhost/");
    expect(defaultClientKey(request, null)).toBe("unknown");
  });

  test("a caller-supplied header list replaces the default order", () => {
    const request = new Request("http://localhost/", {
      headers: {
        "cf-connecting-ip": "1.2.3.4",
        "true-client-ip": "5.6.7.8",
      },
    });
    expect(defaultClientKey(request, null, ["true-client-ip"])).toBe("5.6.7.8");
  });

  test("an untrusted header is ignored even when the request carries it", () => {
    const request = new Request("http://localhost/", {
      headers: { "x-forwarded-for": "9.9.9.9" },
    });
    expect(defaultClientKey(request, null, ["cf-connecting-ip"])).toBe(
      "unknown",
    );
  });
});
