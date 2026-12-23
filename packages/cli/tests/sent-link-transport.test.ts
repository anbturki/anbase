import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, recordModule } from "@anbase/scaffold";
import type { AuthAnswers } from "../src/modules/auth";
import { renderAuth } from "./auth-mcp-render";

const PROXY = "apps/client/src/lib/sent-link-proxy.ts";
const TABLE = "packages/shared/sent-links/index.ts";
const WEB = "http://localhost:3000";
const PACKAGES = [
  "@anbase/sent-links",
  "@anbase/reverse-proxy",
  "@anbase/reverse-proxy/node",
] as const;

type Forward = (request: Request) => Promise<Response>;

let dir: string;
let api: Server;
let apiOrigin: string;
const seen: string[] = [];

// Stands in for better-auth: redirects only a navigation, the way its
// authorize endpoint does (isBrowserFetchRequest answers JSON to cors).
beforeAll(async () => {
  api = createServer((message, response) => {
    const mode = String(message.headers["sec-fetch-mode"]);
    seen.push(mode);
    if (mode === "cors") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end('{"redirect":true}');
      return;
    }
    response.writeHead(302, {
      location: "/api/auth/magic-link/verify?done=1",
      "set-cookie": ["s=1; Path=/", "t=2; Path=/"],
    });
    response.end();
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  apiOrigin = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

afterAll(() => {
  api.close();
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-sent-link-transport-"));
  seen.length = 0;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function isForwarder(value: unknown): value is { forwardSentLink: Forward } {
  return (
    typeof value === "object" &&
    value !== null &&
    "forwardSentLink" in value &&
    typeof value.forwardSentLink === "function"
  );
}

function resolved(source: string, extra: Record<string, string>): string {
  let out = source;
  const specifiers: Record<string, string> = { ...extra };
  for (const name of PACKAGES) {
    specifiers[name] = Bun.resolveSync(name, import.meta.dir);
  }
  for (const [from, to] of Object.entries(specifiers)) {
    out = out.replaceAll(JSON.stringify(from), JSON.stringify(to));
  }
  return out;
}

// The web Worker module, as the manifest records it.
function onWorkers(apiBinding?: string): (ctx: Ctx) => void {
  return (ctx) => {
    recordModule(ctx.manifest, "cloudflare-workers", "0.7.0", { apiBinding });
  };
}

// Stands in for @opennextjs/cloudflare: the Worker env holds an API binding
// that records what it is asked and answers like better-auth's verify.
const OPENNEXT_STUB = `export const calls: string[] = [];
export async function getCloudflareContext() {
  return {
    env: {
      API: {
        fetch: async (url: string) => {
          calls.push(url);
          return new Response(null, { status: 302, headers: { location: "/api/auth/magic-link/verify?done=1" } });
        },
      },
    },
  };
}
`;

async function forwarder(
  answers: AuthAnswers,
  prepare?: (ctx: Ctx) => void,
): Promise<{ source: string; forward: Forward }> {
  const ctx = await renderAuth(dir, answers, true, prepare);
  const source = await ctx.read(PROXY);
  const opennext = join(dir, "opennext-stub.ts");
  writeFileSync(opennext, OPENNEXT_STUB);
  const table = join(dir, "run-table.ts");
  writeFileSync(table, resolved(await ctx.read(TABLE), {}));
  const proxy = join(dir, "run-proxy.ts");
  writeFileSync(
    proxy,
    resolved(source, {
      "@demo/shared/sent-links": table,
      "@opennextjs/cloudflare": opennext,
    }).replace(
      `process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080"`,
      JSON.stringify(apiOrigin),
    ),
  );
  const loaded: unknown = await import(proxy);
  if (!isForwarder(loaded)) throw new Error("no forwardSentLink");
  return { source, forward: loaded.forwardSentLink };
}

function navigation(): Request {
  return new Request(`${WEB}/auth/sign-in-link?token=t`, {
    headers: { "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin" },
  });
}

describe("auth.sentLinkTransport", () => {
  test("node-http (the default) forwards a navigation as one, so the redirect and its cookies come back", async () => {
    const { source, forward } = await forwarder({ emailLinkMode: "direct" });
    expect(source).toContain(
      'import { createNodeHttpReverseProxy } from "@anbase/reverse-proxy/node";',
    );
    const response = await forward(navigation());
    expect({
      seen,
      status: response.status,
      location: response.headers.get("location"),
      cookies: response.headers.getSetCookie(),
    }).toEqual({
      seen: ["navigate"],
      status: 302,
      location: `${WEB}/auth/sign-in-link?done=1`,
      cookies: ["s=1; Path=/", "t=2; Path=/"],
    });
  });

  test("fetch generates the runtime's fetch adapter", async () => {
    const { source } = await forwarder({
      emailLinkMode: "direct",
      sentLinkTransport: "fetch",
    });
    expect(source).toContain(
      'import { createFetchReverseProxy } from "@anbase/reverse-proxy";',
    );
    expect(source).toContain("proxy: createFetchReverseProxy(apiOrigin),");
    expect(source).not.toContain("node:http, not fetch");
  });

  test("with cloudflare-workers applied the default is fetch", async () => {
    const { source } = await forwarder(
      { emailLinkMode: "direct" },
      onWorkers(),
    );
    expect(source).toContain("proxy: createFetchReverseProxy(apiOrigin),");
  });

  test("service-binding forwards through the Worker's api binding, with no hand edit", async () => {
    const { source, forward } = await forwarder(
      { emailLinkMode: "direct", sentLinkTransport: "service-binding" },
      onWorkers("API"),
    );
    expect(source).toContain('const API_BINDING = "API";');
    const response = await forward(navigation());
    const stub = await import(join(dir, "opennext-stub.ts"));
    expect({
      calls: stub.calls,
      status: response.status,
      location: response.headers.get("location"),
    }).toEqual({
      calls: [`${apiOrigin}/api/auth/magic-link/verify?token=t`],
      status: 302,
      location: `${WEB}/auth/sign-in-link?done=1`,
    });
  });

  test("service-binding without cloudflare-workers.apiBinding is refused", async () => {
    await expect(
      renderAuth(
        dir,
        { sentLinkTransport: "service-binding" },
        true,
        onWorkers(),
      ),
    ).rejects.toThrow(
      "auth: sentLinkTransport=service-binding needs cloudflare-workers.apiBinding",
    );
  });

  test("an unknown transport is refused before anything is written", async () => {
    await expect(
      renderAuth(dir, { sentLinkTransport: "xhr" as never }),
    ).rejects.toThrow(
      "auth: sentLinkTransport must be one of node-http, fetch, service-binding, not xhr.",
    );
  });
});
