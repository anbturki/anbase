import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { parseAnswers } from "../src/answers";
import authModule from "../src/modules/auth";
import { AUTH_METHOD } from "../src/modules/auth/methods";
import { resolveSecurity } from "../src/modules/auth/security";
import { createRuntime, LIB, type Runtime } from "./auth-runtime-harness";

const PASSWORD_ONLY = new Set([AUTH_METHOD.password]);

describe("recordedBefore cutoffs", () => {
  test("stay at the version the answers arrived in", () => {
    const cutoffs = Object.entries(authModule.answerSpecs ?? {}).flatMap(
      ([key, spec]) =>
        spec.recordedBefore ? [`${key}@${spec.recordedBefore.version}`] : [],
    );
    expect(cutoffs).toEqual([
      "rateLimit@0.11.0",
      "rateLimitStorage@0.11.0",
      "secureCookies@0.11.0",
      "emailLinkMode@0.12.0",
      "signInEmailLimit@0.26.0",
      "emailRevokeSibling@0.26.0",
    ]);
  });
});

describe("cookieSameSite=strict", () => {
  test("is refused with google sign-in, whose callback is cross-site", () => {
    expect(() => resolveSecurity({ cookieSameSite: "strict" })).toThrow(
      "auth: cookieSameSite=strict cannot be used with google sign-in",
    );
    expect(
      resolveSecurity({ cookieSameSite: "strict" }, PASSWORD_ONLY)
        .cookieSameSite,
    ).toBe("strict");
  });
});

describe("integer answers are held to their range", () => {
  test("above the maximum is refused, like below the minimum", () => {
    expect(() => resolveSecurity({ rateLimitMax: 1_000_001 })).toThrow(
      "auth: rateLimitMax must be an integer from 1 to 1000000, not 1000001.",
    );
    expect(() => resolveSecurity({ rateLimitWindowSeconds: 86_401 })).toThrow(
      "auth: rateLimitWindowSeconds must be an integer from 1 to 86400, not 86401.",
    );
  });
});

describe("auth.rateLimitRules", () => {
  test("parses limits and exemptions, and refuses repeats and bad ranges", () => {
    expect(
      resolveSecurity({
        rateLimitRules: "/sign-in/email=60:5,/email-otp/*=off",
      }).rateLimitRules,
    ).toEqual([
      { path: "/sign-in/email", window: 60, max: 5 },
      { path: "/email-otp/*", off: true },
    ]);
    expect(() => resolveSecurity({ rateLimitRules: "/a=10:1,/a=off" })).toThrow(
      "auth: rateLimitRules names /a more than once.",
    );
    expect(() => resolveSecurity({ rateLimitRules: "/a=0:1" })).toThrow(
      "auth: rateLimitRules gives /a a window of 0 seconds",
    );
    expect(() =>
      parseAnswers(["auth.rateLimitRules=sign-in=10:1"], [authModule]),
    ).toThrow();
  });
});

describe("rule paths", () => {
  test("are relative to the auth mount, segment by segment", () => {
    expect(resolveSecurity({ rateLimitRules: "/=off" }).rateLimitRules).toEqual(
      [{ path: "/", off: true }],
    );
    expect(() =>
      resolveSecurity({ rateLimitRules: "/api/auth/sign-in/email=60:5" }),
    ).toThrow(
      "paths are relative to the auth mount, so write it without /api/auth.",
    );
    for (const path of ["/a//b", "/a/../b", "/a/./b", "/a/"]) {
      expect(() => resolveSecurity({ rateLimitRules: `${path}=60:5` })).toThrow(
        `auth: rateLimitRules names ${path}, which has an empty, "." or ".." segment or a trailing /.`,
      );
    }
  });
});

describe("auth.trustedProxies", () => {
  test("defaults to none, better-auth's own; entries are addresses or ranges", () => {
    expect(resolveSecurity({}).trustedProxies).toEqual([]);
    expect(
      resolveSecurity({ trustedProxies: "10.0.0.1,192.0.2.0/24" })
        .trustedProxies,
    ).toEqual(["10.0.0.1", "192.0.2.0/24"]);
    expect(() =>
      parseAnswers(["auth.trustedProxies=proxy.local"], [authModule]),
    ).toThrow();
    expect(
      resolveSecurity({ trustedProxies: "fe80::1,2001:db8::/32" })
        .trustedProxies,
    ).toEqual(["fe80::1", "2001:db8::/32"]);
  });

  test("refuses every entry that is not an address or a bounded range", () => {
    const refused: Record<string, string> = {
      "1.2.3": "1.2.3 is not an IP address or CIDR range",
      "999.1.1.1": "999.1.1.1 is not an IP address or CIDR range",
      "::::": ":::: is not an IP address or CIDR range",
      aa: "aa is not an IP address or CIDR range",
      "10.0.0.0/99": "10.0.0.0/99 has a prefix outside 0-32",
      "fe80::/200": "fe80::/200 has a prefix outside 0-128",
      "0.0.0.0/0": "0.0.0.0/0 trusts every address",
      "::/0": "::/0 trusts every address",
    };
    for (const [entry, message] of Object.entries(refused)) {
      expect(() =>
        resolveSecurity({ trustedProxies: `10.0.0.1,${entry}` }),
      ).toThrow(`auth: trustedProxies: ${message}`);
      expect(() =>
        parseAnswers([`auth.trustedProxies=${entry}`], [authModule]),
      ).toThrow();
    }
  });
});

describe("a multi-hop x-forwarded-for", () => {
  async function runtimeWith(trustedProxies: string): Promise<Runtime> {
    return createRuntime(
      {
        methods: ["password"],
        rateLimitStorage: "memory",
        rateLimitRules: "/sign-in/email=60:1",
        trustedProxies,
      },
      async (importLib) => {
        const security = await importLib("auth-security.ts");
        const options = security.authSecurity;
        return typeof options === "object" && options !== null ? options : {};
      },
    );
  }

  async function statusesFor(runtime: Runtime): Promise<number[]> {
    const statuses: number[] = [];
    for (const client of ["198.51.100.5", "198.51.100.6"]) {
      const reply = await runtime.post(
        "/sign-in/email",
        { email: "nobody@example.com", password: "password1234" },
        undefined,
        { "x-forwarded-for": `${client}, 10.0.0.1` },
      );
      statuses.push(reply.status);
    }
    runtime.cleanup();
    return statuses;
  }

  test("keys each client once the proxy is trusted, and one bucket without", async () => {
    expect(await statusesFor(await runtimeWith("10.0.0.1"))).toEqual([
      401, 401,
    ]);
    expect(await statusesFor(await runtimeWith(""))).toEqual([401, 429]);
  });
});

describe("auth.ipAddressHeaders", () => {
  test("defaults to better-auth's own x-forwarded-for", () => {
    expect(resolveSecurity({}).ipAddressHeaders).toEqual(["x-forwarded-for"]);
    expect(() =>
      parseAnswers(["auth.ipAddressHeaders=X Forwarded"], [authModule]),
    ).toThrow();
  });
});

describe("rules and IP headers in better-auth", () => {
  let runtime: Runtime;

  beforeAll(async () => {
    runtime = await createRuntime(
      {
        methods: ["password"],
        rateLimitStorage: "memory",
        rateLimitRules: "/sign-in/email=60:1,/sign-up/email=off",
        ipAddressHeaders: "cf-connecting-ip",
      },
      async (importLib) => {
        const security = await importLib("auth-security.ts");
        const options = security.authSecurity;
        return typeof options === "object" && options !== null ? options : {};
      },
    );
  });

  afterAll(() => runtime.cleanup());

  function signIn(ip: string) {
    return runtime.post(
      "/sign-in/email",
      { email: "nobody@example.com", password: "password1234" },
      undefined,
      { "cf-connecting-ip": ip },
    );
  }

  test("the file carries both", async () => {
    const source = await Bun.file(
      `${runtime.dir}/${LIB}/auth-security.ts`,
    ).text();
    expect(source).toContain(
      '      "/sign-in/email": { window: 60, max: 1 },\n      "/sign-up/email": false,\n',
    );
    expect(source).toContain('      ipAddressHeaders: ["cf-connecting-ip"],\n');
  });

  test("a path rule replaces better-auth's own, keyed by the configured header", async () => {
    expect((await signIn("198.51.100.1")).status).toBe(401);
    expect((await signIn("198.51.100.1")).status).toBe(429);
    expect((await signIn("198.51.100.2")).status).toBe(401);
  });

  test("an exempt path is never limited", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reply = await runtime.post(
        "/sign-up/email",
        {
          email: `n${attempt}@example.com`,
          password: "password1234",
          name: "n",
        },
        undefined,
        { "cf-connecting-ip": "198.51.100.9" },
      );
      statuses.push(reply.status);
    }
    expect(statuses.includes(429)).toBe(false);
  });
});
