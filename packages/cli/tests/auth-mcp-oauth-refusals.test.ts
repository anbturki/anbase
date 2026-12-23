import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordModule } from "@anbase/scaffold";
import authModule from "../src/modules/auth";
import clientModule from "../src/modules/client";
import { renderAuth } from "./auth-mcp-render";

const ON = { mcpOAuth: true } as const;
const FIXTURES = join(import.meta.dir, "fixtures/auth-mcp-off");

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-mcp-refusals-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("mcpOAuth unset", () => {
  // Recorded from the auth module before MCP OAuth existed (the same render
  // with the same-origin proxy on and every answer at its default), plus the
  // extension-file spreads auth 0.15.0 added and the sign-in secrets and
  // email limit plugins auth 0.26.0 added.
  test("auth.ts, auth-client.ts and the sent-links table render as before", async () => {
    const ctx = await renderAuth(dir, {});
    for (const [path, fixture] of [
      ["apps/backend/src/lib/auth.ts", "auth.ts.txt"],
      ["apps/client/src/lib/auth-client.ts", "auth-client.ts.txt"],
      ["packages/shared/sent-links/index.ts", "sent-links.ts.txt"],
    ] as const) {
      expect(await ctx.read(path)).toBe(
        readFileSync(join(FIXTURES, fixture), "utf8"),
      );
    }
  });
});

describe("combinations mcpOAuth refuses", () => {
  test("a SameSite=None session cookie is refused before anything is written", async () => {
    await expect(
      renderAuth(dir, {
        ...ON,
        cookieSameSite: "none",
        secureCookies: "always",
      }),
    ).rejects.toThrow("auth: mcpOAuth cannot run with cookieSameSite=none");
    expect(
      await Bun.file(join(dir, "apps/backend/src/lib/auth.ts")).exists(),
    ).toBe(false);
  });

  test("the same-origin proxy cannot be turned off under mcpOAuth", async () => {
    const ctx = await renderAuth(dir, ON);
    recordModule(ctx.manifest, "auth", authModule.version, ON);
    recordModule(ctx.manifest, "client", clientModule.version, {
      sameOriginApiProxy: false,
    });
    expect(authModule.observes).toContain("client");
    await expect(
      Promise.resolve(
        authModule.checkRender?.({ before: ctx, after: ctx, applying: false }),
      ),
    ).rejects.toThrow(
      "mcpOAuth publishes its sign-in, consent and token endpoints",
    );
  });
});
