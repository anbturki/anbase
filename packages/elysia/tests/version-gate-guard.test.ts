import { describe, expect, test } from "bun:test";
import { createLogger } from "@anbase/logger";
import type { VersionRequirement } from "@anbase/version-gate";
import { Elysia } from "elysia";
import { errorPlugin } from "../src/error-plugin";
import { requestIdPlugin } from "../src/request-id-plugin";
import {
  DEFAULT_PLATFORM_HEADER,
  DEFAULT_VERSION_HEADER,
  versionGateGuard,
} from "../src/version-gate-guard";

function silentLogger() {
  return createLogger({ name: "test", level: "silent" });
}

const REQUIREMENTS: Record<string, VersionRequirement> = {
  ios: {
    minimumVersion: "2.0.0",
    meta: { updateUrl: "https://example.com/ios" },
  },
};

function appWithLookup(
  lookup: (platform: string) => VersionRequirement | undefined = (p) =>
    REQUIREMENTS[p],
) {
  return new Elysia()
    .use(requestIdPlugin)
    .use(errorPlugin(silentLogger()))
    .use(versionGateGuard(lookup))
    .get("/ping", () => "pong", { versionGate: true })
    .get("/health", () => "ok", { versionGate: false });
}

function requestWith(
  platform: string | undefined,
  version: string | undefined,
) {
  const headers: Record<string, string> = {};
  if (platform !== undefined) headers[DEFAULT_PLATFORM_HEADER] = platform;
  if (version !== undefined) headers[DEFAULT_VERSION_HEADER] = version;
  return new Request("http://localhost/ping", { headers });
}

describe("versionGateGuard", () => {
  test("blocks a client below the resolved minimum version", async () => {
    const response = await appWithLookup().handle(requestWith("ios", "1.9.0"));
    expect(response.status).toBe(403);
    const body = (await response.json()) as {
      detail?: { reason?: string; minimumVersion?: string; updateUrl?: string };
    };
    expect(body.detail?.reason).toBe("upgrade_required");
    expect(body.detail?.minimumVersion).toBe("2.0.0");
    expect(body.detail?.updateUrl).toBe("https://example.com/ios");
  });

  test("admits a client at or above the minimum version", async () => {
    expect(
      (await appWithLookup().handle(requestWith("ios", "2.0.0"))).status,
    ).toBe(200);
    expect(
      (await appWithLookup().handle(requestWith("ios", "2.1.0"))).status,
    ).toBe(200);
  });

  test("passes through when neither header is present", async () => {
    const response = await appWithLookup().handle(
      requestWith(undefined, undefined),
    );
    expect(response.status).toBe(200);
  });

  test("passes through for an unrecognized platform key", async () => {
    const response = await appWithLookup().handle(
      requestWith("android", "0.0.1"),
    );
    expect(response.status).toBe(200);
  });

  test("passes through for an unparseable client version, rather than blocking", async () => {
    const response = await appWithLookup().handle(
      requestWith("ios", "not-a-version"),
    );
    expect(response.status).toBe(200);
  });

  test("a route opted out with versionGate: false is never gated", async () => {
    const app = appWithLookup();
    const response = await app.handle(
      new Request("http://localhost/health", {
        headers: {
          [DEFAULT_PLATFORM_HEADER]: "ios",
          [DEFAULT_VERSION_HEADER]: "0.0.1",
        },
      }),
    );
    expect(response.status).toBe(200);
  });

  test("configurable header names replace the defaults", async () => {
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(silentLogger()))
      .use(
        versionGateGuard((p) => REQUIREMENTS[p], {
          platformHeader: "x-platform",
          versionHeader: "x-version",
        }),
      )
      .get("/ping", () => "pong", { versionGate: true });

    const blocked = await app.handle(
      new Request("http://localhost/ping", {
        headers: { "x-platform": "ios", "x-version": "1.0.0" },
      }),
    );
    expect(blocked.status).toBe(403);

    // The old default header names no longer have any effect.
    const passthrough = await app.handle(requestWith("ios", "1.0.0"));
    expect(passthrough.status).toBe(200);
  });
});
