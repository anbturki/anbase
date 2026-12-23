import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, createCtx } from "@anbase/scaffold";
import { AnswerError, parseAnswers, withDefaultAnswers } from "../src/answers";
import anbaseModule from "../src/modules/anbase";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import posthogModule from "../src/modules/posthog";
import sharedModule from "../src/modules/shared";

const LAYOUT = `import "./globals.css";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;

const INIT = "apps/client/src/lib/posthog-client.ts";
const PROVIDER = "apps/client/src/providers/posthog-provider.tsx";
const INSTRUMENTATION = "apps/client/src/instrumentation-client.ts";
const SERVER = "apps/backend/src/lib/posthog.ts";

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-posthog-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "web",
    target: "render",
  });
  await baseModule.apply(ctx, {});
  await ctx.write("apps/client/package.json", '{ "name": "client" }\n');
  await ctx.write("apps/client/src/app/layout.tsx", LAYOUT);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function answers(...raws: string[]) {
  const parsed = parseAnswers(raws, [posthogModule]).posthog ?? {};
  return withDefaultAnswers([posthogModule], { posthog: parsed }).posthog ?? {};
}

describe("posthog defaults", () => {
  test("starts posthog-js from instrumentation-client, before hydration", async () => {
    await posthogModule.apply(ctx, answers());

    expect(await ctx.read(INSTRUMENTATION)).toBe(
      'import "./lib/posthog-client";\n',
    );
    const init = await ctx.read(INIT);
    expect(init).toContain('defaults: "2026-05-30"');
    expect(init).toContain('ui_host: "https://us.posthog.com"');
    expect(init).toContain(
      'api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com"',
    );
    expect(init).toContain('capture_pageview: "history_change"');
    expect(init).toContain('person_profiles: "identified_only"');
    expect(init).toContain("\nstartPostHog();\n");
    expect(init).not.toContain("__loaded");

    const provider = await ctx.read(PROVIDER);
    expect(provider).not.toContain("init(");
    expect(provider).not.toContain("useEffect");
    expect(provider).toContain("<PostHogReactProvider client={posthog}>");
    expect(await ctx.read("apps/client/src/app/layout.tsx")).toContain(
      "<PostHogProvider>{children}</PostHogProvider>",
    );
    expect(await ctx.read(".env.example")).toContain(
      "NEXT_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com",
    );
    expect(await ctx.exists(SERVER)).toBe(false);
  });

  test("records every answer's default", () => {
    expect(answers()).toEqual({
      initLocation: "instrumentation-client",
      region: "us",
      apiHost: "",
      uiHost: "",
      defaults: "2026-05-30",
      personProfiles: "identified_only",
    });
  });

  test("joins an instrumentation-client the project already has, and revert leaves it", async () => {
    const own = 'import { initErrors } from "./lib/errors";\n\ninitErrors();\n';
    await ctx.write(INSTRUMENTATION, own);
    await posthogModule.apply(ctx, answers());
    await posthogModule.apply(ctx, answers());
    expect(await ctx.read(INSTRUMENTATION)).toBe(
      `import "./lib/posthog-client";\n${own}`,
    );

    await posthogModule.revert?.(ctx, answers());
    expect(await ctx.read(INSTRUMENTATION)).toBe(own);
    expect(await ctx.exists(INIT)).toBe(false);
    expect(await ctx.exists(PROVIDER)).toBe(false);
  });

  test("revert deletes an instrumentation-client it wrote", async () => {
    await posthogModule.apply(ctx, answers());
    await posthogModule.revert?.(ctx, answers());
    expect(await ctx.exists(INSTRUMENTATION)).toBe(false);
  });

  test("gains its server client when a backend shows up later", async () => {
    await posthogModule.apply(ctx, answers("posthog.region=eu"));
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    ctx.manifest.modules.posthog = {
      version: posthogModule.version,
      appliedAt: new Date(0).toISOString(),
      answers: answers("posthog.region=eu"),
    };
    await posthogModule.onSiblingApplied?.(ctx, {
      id: "backend",
      version: "0.1.0",
      answers: {},
    });

    const server = await ctx.read(SERVER);
    expect(server).toContain("getPostHog(): PostHog | null");
    expect(server).toContain('z.string().default("https://eu.i.posthog.com")');
    expect(await ctx.read(".env.example")).toContain(
      "POSTHOG_HOST=https://eu.i.posthog.com",
    );
  });
});

describe("posthog answers", () => {
  test("provider starts posthog-js in its effect and writes no instrumentation-client", async () => {
    await posthogModule.apply(ctx, answers("posthog.initLocation=provider"));
    expect(await ctx.exists(INSTRUMENTATION)).toBe(false);
    const provider = await ctx.read(PROVIDER);
    expect(provider).toContain("startPostHog();");
    expect(provider).toContain(
      'import { startPostHog } from "@/lib/posthog-client";',
    );
    expect(await ctx.read(INIT)).not.toContain("\nstartPostHog();\n");
  });

  test("hosts, defaults and person profiles reach the init", async () => {
    await posthogModule.apply(
      ctx,
      answers(
        "posthog.apiHost=https://ph.example.com/ingest",
        "posthog.uiHost=https://eu.posthog.com",
        "posthog.defaults=unset",
        "posthog.personProfiles=always",
      ),
    );
    const init = await ctx.read(INIT);
    expect(init).toContain('?? "https://ph.example.com/ingest"');
    expect(init).toContain('ui_host: "https://eu.posthog.com"');
    expect(init).toContain('defaults: "unset"');
    expect(init).toContain('person_profiles: "always"');
  });

  test("the eu region moves both hosts, and an empty host answer follows the region", async () => {
    await posthogModule.apply(
      ctx,
      answers("posthog.region=eu", "posthog.apiHost=", "posthog.uiHost="),
    );
    const init = await ctx.read(INIT);
    expect(init).toContain('?? "https://eu.i.posthog.com"');
    expect(init).toContain('ui_host: "https://eu.posthog.com"');
    expect(await ctx.read(".env.example")).toContain(
      "NEXT_PUBLIC_POSTHOG_HOST=https://eu.i.posthog.com",
    );
  });

  test("an apiHost override keeps the region's ui_host", async () => {
    await posthogModule.apply(
      ctx,
      answers("posthog.apiHost=https://ph.example.com/ingest"),
    );
    const init = await ctx.read(INIT);
    expect(init).toContain('?? "https://ph.example.com/ingest"');
    expect(init).toContain('ui_host: "https://us.posthog.com"');
  });

  test("uiHost none leaves ui_host out", async () => {
    await posthogModule.apply(ctx, answers("posthog.uiHost=none"));
    expect(await ctx.read(INIT)).not.toContain("ui_host");
  });

  test.each([
    "posthog.apiHost=https://x.example.com/",
    'posthog.apiHost=https://x.example.com"+alert(1)+"',
    "posthog.uiHost=ftp://x.example.com",
    "posthog.region=asia",
    "posthog.defaults=latest",
    "posthog.personProfiles=sometimes",
    "posthog.initLocation=layout",
  ])("refuses %s", (raw) => {
    expect(() => parseAnswers([raw], [posthogModule])).toThrow(AnswerError);
  });
});
