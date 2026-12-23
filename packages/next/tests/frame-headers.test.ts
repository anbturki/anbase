import { describe, expect, test } from "bun:test";
import {
  FRAME_ANCESTOR,
  FramingConfigError,
  type FramingErrorCode,
  framingRules,
  withPreset,
} from "../src/index";

const DENY = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
];

async function headersOf(config: {
  headers?: () => Promise<readonly unknown[]> | readonly unknown[];
}) {
  if (config.headers === undefined) throw new Error("no headers()");
  return await config.headers();
}

function codeOf(run: () => unknown): FramingErrorCode | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof FramingConfigError) return error.code;
    throw error;
  }
  return undefined;
}

describe("withPreset framing", () => {
  test("denies framing on every path by default", async () => {
    expect(await headersOf(withPreset({}))).toEqual([
      { source: "/:path*", headers: DENY },
    ]);
  });

  test("keeps the project's rules after the preset's, so they win on the same key", async () => {
    const own = {
      source: "/embed",
      headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
    };
    const config = withPreset({ headers: async () => [own] });
    expect(await headersOf(config)).toEqual([
      { source: "/:path*", headers: DENY },
      own,
    ]);
  });

  test("takes a synchronous project headers() too", async () => {
    const own = { source: "/a", headers: [{ key: "x-a", value: "1" }] };
    const config = withPreset({ headers: () => [own] });
    expect((await headersOf(config)).at(-1)).toEqual(own);
  });

  test("framing: false leaves the config as before, project headers() included", () => {
    const own = () => [];
    expect(withPreset({}, { framing: false })).toEqual({
      reactStrictMode: true,
      poweredByHeader: false,
      productionBrowserSourceMaps: false,
    });
    expect(withPreset({ headers: own }, { framing: false }).headers).toBe(own);
  });

  test("'self' sends SAMEORIGIN; an allow-list sends frame-ancestors only", () => {
    const self = framingRules({ ancestors: [FRAME_ANCESTOR.self] });
    expect(self[0]?.headers).toEqual([
      { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
    ]);
    const partner = framingRules({
      ancestors: ["'self'", "https://partner.example"],
    });
    expect(partner[0]?.headers).toEqual([
      {
        key: "Content-Security-Policy",
        value: "frame-ancestors 'self' https://partner.example",
      },
    ]);
  });

  test("sources narrow the default and rules set per-path values after it", () => {
    const rules = framingRules({
      sources: ["/auth/:path*"],
      rules: [{ source: "/embed/:path*", ancestors: ["https://host.example"] }],
    });
    expect(rules.map((rule) => rule.source)).toEqual([
      "/auth/:path*",
      "/embed/:path*",
    ]);
    expect(rules[1]?.headers[0]?.value).toBe(
      "frame-ancestors https://host.example",
    );
  });

  test("a header builder replaces how ancestors become headers", () => {
    const rules = framingRules({
      headers: (ancestors) => [{ key: "x-frames", value: ancestors.join(",") }],
    });
    expect(rules[0]?.headers).toEqual([{ key: "x-frames", value: "'none'" }]);
  });

  test("refuses bad values with a stable code", () => {
    expect(codeOf(() => framingRules({ sources: ["auth"] }))).toBe(
      "FRAMING_INVALID_SOURCE",
    );
    expect(
      codeOf(() => framingRules({ ancestors: ["'none'; script-src *"] })),
    ).toBe("FRAMING_INVALID_ANCESTOR");
    expect(
      codeOf(() => framingRules({ ancestors: ["'none'", "'self'"] })),
    ).toBe("FRAMING_NONE_NOT_ALONE");
    expect(codeOf(() => framingRules({ ancestors: [] }))).toBe(
      "FRAMING_EMPTY_ANCESTORS",
    );
    expect(
      codeOf(() => withPreset({}, { framing: { ancestors: ["a\nb"] } })),
    ).toBe("FRAMING_INVALID_ANCESTOR");
  });

  test("refuses separators, quotes and spaces in ancestors, sources and built headers", () => {
    expect({
      comma: codeOf(() =>
        framingRules({ ancestors: ["https://a.example,https://b.example"] }),
      ),
      space: codeOf(() =>
        framingRules({ ancestors: ["https://a.example https://b.example"] }),
      ),
      quote: codeOf(() => framingRules({ ancestors: ["'unsafe-inline'"] })),
      semicolon: codeOf(() =>
        framingRules({ ancestors: ["https://a.example;"] }),
      ),
      ruleSource: codeOf(() =>
        framingRules({ rules: [{ source: "embed", ancestors: ["'self'"] }] }),
      ),
      sourceSpace: codeOf(() => framingRules({ sources: ["/a b"] })),
      builtCrlf: codeOf(() =>
        framingRules({
          headers: () => [{ key: "x-frames", value: "a\r\nset-cookie: x=1" }],
        }),
      ),
      builtKey: codeOf(() =>
        framingRules({ headers: () => [{ key: "x frames", value: "a" }] }),
      ),
    }).toEqual({
      comma: "FRAMING_INVALID_ANCESTOR",
      space: "FRAMING_INVALID_ANCESTOR",
      quote: "FRAMING_INVALID_ANCESTOR",
      semicolon: "FRAMING_INVALID_ANCESTOR",
      ruleSource: "FRAMING_INVALID_SOURCE",
      sourceSpace: "FRAMING_INVALID_SOURCE",
      builtCrlf: "FRAMING_INVALID_HEADER",
      builtKey: "FRAMING_INVALID_HEADER",
    });
  });

  test("a static export gets no headers(), which Next.js cannot send for it", () => {
    expect(withPreset({ output: "export" }).headers).toBeUndefined();
  });
});
