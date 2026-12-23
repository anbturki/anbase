import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, createCtx, recordModule } from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import authModule from "../src/modules/auth";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";
import { anbaseSpec } from "../src/versions";

const SENT_LINKS_PATH = "packages/shared/sent-links/index.ts";
const PROXY_PATH = "apps/client/src/lib/sent-link-proxy.ts";
const SENT_LINKS = "@anbase/sent-links";
const REVERSE_PROXY = "@anbase/reverse-proxy";

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-sent-links-package-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function applyAuth(
  sameOriginApiProxy: boolean,
  answers: Record<string, unknown> = {},
): Promise<void> {
  await baseModule.apply(ctx, {});
  await anbaseModule.apply(ctx, {});
  await sharedModule.apply(ctx, {});
  await dbModule.apply(ctx, {});
  await backendModule.apply(ctx, {});
  await ctx.write(
    "apps/client/package.json",
    JSON.stringify({ name: "client", scripts: {} }),
  );
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await clientModule.apply(ctx, { sameOriginApiProxy });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy,
  });
  await authModule.apply(ctx, answers);
}

function commandsIn(workspace: string, verb: string): string[] {
  return ctx.recorded
    .filter((command) => command.cwd === join(dir, workspace))
    .filter((command) => command.args[0] === verb)
    .flatMap((command) => command.args.slice(1));
}

async function declare(workspace: string, names: readonly string[]) {
  await ctx.patchPkg(workspace, (pkg) => {
    pkg.dependencies = Object.fromEntries(names.map((name) => [name, "*"]));
  });
}

describe("the sent-links table and forwarder come from @anbase/sent-links", () => {
  test("the table imports createSentLinks and keeps the helpers as named exports", async () => {
    await applyAuth(true);
    const table = await ctx.read(SENT_LINKS_PATH);
    expect(table).toStartWith(
      'import { createSentLinks, SENT_LINK_FORWARD } from "@anbase/sent-links";\n',
    );
    expect(table).toContain("const sentLinks = createSentLinks(SENT_LINKS);\n");
    expect(table).toContain(
      "export const { publishedUrl, pageUrl, internalUrlFor, publishedLocation } =\n  sentLinks;\n",
    );
    expect(table).not.toContain("function movePath");

    const proxy = await ctx.read(PROXY_PATH);
    expect(proxy).toContain(
      'import { createNodeHttpReverseProxy } from "@anbase/reverse-proxy/node";',
    );
    expect(proxy).toContain("proxy: createNodeHttpReverseProxy(apiOrigin),");
    expect(proxy).toContain(
      'import { SENT_LINKS } from "@demo/shared/sent-links";',
    );
    expect(proxy).toContain(
      "export const forwardSentLink = createSentLinkForwarder(\n  createSentLinks(SENT_LINKS),\n",
    );
    expect(proxy).not.toContain("fetch(");
  });

  test("apply installs the package into shared and the forwarder's packages into the client", async () => {
    await applyAuth(true);
    expect(commandsIn("packages/shared", "add")).toContain(
      anbaseSpec(SENT_LINKS),
    );
    expect(commandsIn("apps/client", "add")).toEqual(
      expect.arrayContaining([
        anbaseSpec(SENT_LINKS),
        anbaseSpec(REVERSE_PROXY),
      ]),
    );
  });

  test("an invitation-only table installs the package into shared alone", async () => {
    await applyAuth(false, { organizations: true });
    expect(await ctx.exists(SENT_LINKS_PATH)).toBe(true);
    expect(await ctx.exists(PROXY_PATH)).toBe(false);
    expect(commandsIn("packages/shared", "add")).toContain(
      anbaseSpec(SENT_LINKS),
    );
    expect(commandsIn("apps/client", "add")).not.toContain(
      anbaseSpec(REVERSE_PROXY),
    );
  });

  test("revert removes what apply installed", async () => {
    await applyAuth(true);
    await declare("packages/shared", [SENT_LINKS]);
    await declare("apps/client", ["@demo/shared", SENT_LINKS, REVERSE_PROXY]);
    await authModule.revert?.(ctx, {});
    expect(commandsIn("packages/shared", "remove")).toContain(SENT_LINKS);
    expect(commandsIn("apps/client", "remove")).toEqual(
      expect.arrayContaining([SENT_LINKS, REVERSE_PROXY]),
    );
  });

  test("the generated forwarder serves a table written before the package, which exports only SENT_LINKS", async () => {
    await applyAuth(true, { sentLinkTransport: "fetch" });
    const table = join(dir, "old-table.ts");
    writeFileSync(
      table,
      `export const SENT_LINKS = {
  magicLinkVerify: {
    published: "/auth/sign-in-link",
    internal: "/api/auth/magic-link/verify",
  },
  errorPage: { published: "/auth/error", internal: null },
} as const;
`,
    );
    const proxyFile = join(dir, "proxy.ts");
    let proxy = (await ctx.read(PROXY_PATH)).replace(
      '"@demo/shared/sent-links"',
      JSON.stringify(table),
    );
    for (const name of [SENT_LINKS, REVERSE_PROXY]) {
      proxy = proxy.replace(
        JSON.stringify(name),
        JSON.stringify(Bun.resolveSync(name, import.meta.dir)),
      );
    }
    writeFileSync(proxyFile, proxy);
    const loaded: unknown = await import(proxyFile);
    if (!isForwarderModule(loaded)) throw new Error("no forwardSentLink");
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 302 }),
    );
    try {
      const response = await loaded.forwardSentLink(
        new Request("http://localhost:3000/auth/sign-in-link?token=t"),
      );
      expect(response.status).toBe(302);
      expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
        "http://localhost:8080/api/auth/magic-link/verify?token=t",
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

type Forward = (request: Request) => Promise<Response>;

function isForwarderModule(
  value: unknown,
): value is { forwardSentLink: Forward } {
  return (
    typeof value === "object" &&
    value !== null &&
    "forwardSentLink" in value &&
    typeof value.forwardSentLink === "function"
  );
}
