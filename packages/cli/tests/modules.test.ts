import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  checkConflicts,
  createCtx,
  type Module,
  recordModule,
  run,
} from "@anbase/scaffold";
import { defaultAnswers } from "../src/answers";
import { findManifestConflicts } from "../src/commands/add";
import {
  findBuiltInModule,
  listBuiltInModules,
  modulesByIds,
} from "../src/discovery";
import anbaseModule from "../src/modules/anbase";
import authModule, {
  type AuthMethod,
  mountAuthRoutes,
} from "../src/modules/auth";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import biomeModule from "../src/modules/biome";
import cacheModule from "../src/modules/cache";
import clientModule from "../src/modules/client";
import cloudflareWorkersModule from "../src/modules/cloudflare-workers";
import composeModule from "../src/modules/compose";
import dbModule from "../src/modules/db";
import edenModule from "../src/modules/eden";
import emailModule from "../src/modules/email";
import formsModule from "../src/modules/forms";
import i18nModule, {
  patchLayoutForIntl,
  wrapNextConfigWithIntl,
} from "../src/modules/i18n";
import { BACKEND_DIR } from "../src/modules/paths";
import polarModule, { mountPolarRoutes } from "../src/modules/polar";
import queryModule from "../src/modules/query";
import sharedModule from "../src/modules/shared";
import storageModule from "../src/modules/storage";
import stripeModule, { mountStripeRoutes } from "../src/modules/stripe";
import { addTailwindSource } from "../src/modules/tailwind-source";
import themeModule, {
  suppressHtmlHydrationWarning,
} from "../src/modules/theme";
import uiModule from "../src/modules/ui";

function builtInModule(id: string): Module {
  const found = findBuiltInModule(id);
  if (!found) throw new Error(`no ${id} module`);
  return found;
}

const turborepoModule = builtInModule("turborepo");

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-modules-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await ctx.read(path)) as Record<string, unknown>;
}

describe("base", () => {
  test("lays the workspace floor and revert keeps package.json", async () => {
    await baseModule.apply(ctx, {});
    const pkg = await readJson("package.json");
    expect(pkg.name).toBe("@demo/root");
    expect(pkg.workspaces).toEqual(["apps/*", "packages/*"]);
    expect(await ctx.exists("tsconfig.base.json")).toBe(true);
    expect(await ctx.exists(".editorconfig")).toBe(true);

    await baseModule.revert?.(ctx, {});
    expect(await ctx.exists("tsconfig.base.json")).toBe(false);
    expect(await ctx.exists("package.json")).toBe(true);
  });

  test("apply preserves user values via ??=", async () => {
    await ctx.write("package.json", JSON.stringify({ name: "custom-root" }));
    await baseModule.apply(ctx, {});
    const pkg = await readJson("package.json");
    expect(pkg.name).toBe("custom-root");
  });
});

describe("biome", () => {
  test("writes config + root scripts, revert removes both", async () => {
    await baseModule.apply(ctx, {});
    await biomeModule.apply(ctx, {});
    expect(await ctx.exists("biome.json")).toBe(true);
    const pkg = await readJson("package.json");
    expect((pkg.scripts as Record<string, string>).lint).toBe("biome check .");

    await biomeModule.revert?.(ctx, {});
    expect(await ctx.exists("biome.json")).toBe(false);
    const after = await readJson("package.json");
    expect(
      (after.scripts as Record<string, string> | undefined)?.lint,
    ).toBeUndefined();
  });
});

describe("anbase", () => {
  test("defaults to npm with no bunfig.toml and enables the plugin", async () => {
    await anbaseModule.apply(ctx, {});
    expect(await ctx.exists("bunfig.toml")).toBe(false);
    expect(await readJson(".claude/settings.json")).toEqual({
      extraKnownMarketplaces: {
        anbase: { source: { source: "github", repo: "anbturki/anbase" } },
      },
      enabledPlugins: { "anbase-kit@anbase": true },
      env: { ANBASE_MCP_SOURCES: "project,plugin-data" },
    });
    expect(await ctx.exists(".mcp.json")).toBe(false);
    expect(await ctx.exists("CLAUDE.md")).toBe(false);
  });

  test("the registry answer switches to a local Verdaccio", async () => {
    await anbaseModule.apply(ctx, { registry: "verdaccio" });
    expect(await ctx.read("bunfig.toml")).toContain("http://127.0.0.1:4873/");
  });

  test("claude-md appends idempotently and revert removes only owned content", async () => {
    await ctx.write("CLAUDE.md", "# My project\n");
    const answers = { agentInstructions: "claude-md" } as const;
    await anbaseModule.apply(ctx, answers);
    await anbaseModule.apply(ctx, answers);
    const applied = await ctx.read("CLAUDE.md");
    expect(applied.split("## anbase")).toHaveLength(2);

    await anbaseModule.revert?.(ctx, answers);
    const reverted = await ctx.read("CLAUDE.md");
    expect(reverted).toContain("# My project");
    expect(reverted).not.toContain("## anbase");
    expect(await ctx.exists("bunfig.toml")).toBe(false);
    expect(await ctx.exists(".claude/settings.json")).toBe(false);
  });
});

describe("shared", () => {
  test("emits the @anbase/env config seam, revert wipes the tree", async () => {
    await sharedModule.apply(ctx, {});
    const config = await ctx.read("packages/shared/config/index.ts");
    expect(config).toContain('from "@anbase/env"');
    expect(config).toContain("loadEnv(schema)");
    const pkg = await readJson("packages/shared/package.json");
    expect(pkg.name).toBe("@demo/shared");
    expect(await ctx.read(".env.example")).toContain("LOG_LEVEL=info");

    await sharedModule.revert?.(ctx, {});
    expect(await ctx.exists("packages/shared")).toBe(false);
    expect(await ctx.read(".env.example")).toContain("# LOG_LEVEL=info");
  });
});

describe("db", () => {
  test("wires @anbase/db's lazy client and migration-only scripts", async () => {
    await dbModule.apply(ctx, {});
    const client = await ctx.read("packages/db/src/client.ts");
    expect(client).toContain("createLazySingleton");
    expect(client).toContain('from "@demo/shared/config"');
    const pkg = await readJson("packages/db/package.json");
    const scripts = pkg.scripts as Record<string, string>;
    for (const command of ["generate", "migrate", "check", "studio"]) {
      expect(scripts[`db:${command}`]).toBe(
        `bun --env-file=../../.env run drizzle-kit ${command}`,
      );
    }
    expect(scripts["db:push"]).toBeUndefined();
    expect(await ctx.read(".env.example")).toContain("DATABASE_URL=");
  });

  test("a fresh project with no existing db signal scaffolds packages/db unchanged", async () => {
    await dbModule.apply(ctx, {});
    expect(await ctx.exists("packages/db/src/client.ts")).toBe(true);
    expect(ctx.manifest.modules.db).toBeUndefined();
  });

  test("refuses when a DATABASE_URL is already recorded and db isn't in the manifest", async () => {
    await ctx.write(".env.example", "DATABASE_URL=postgres://existing/app\n");

    await expect(dbModule.apply(ctx, {})).rejects.toThrow(
      /DATABASE_URL already defined/,
    );
    expect(await ctx.exists("packages/db/package.json")).toBe(false);
  });

  test("refuses when a non-empty backend db directory exists and db isn't in the manifest", async () => {
    await ctx.write(
      `${BACKEND_DIR}/src/lib/db/schema.ts`,
      "// hand-rolled schema\n",
    );

    await expect(dbModule.apply(ctx, {})).rejects.toThrow(
      new RegExp(`non-empty ${BACKEND_DIR}/src/lib/db directory`),
    );
    expect(await ctx.exists("packages/db/package.json")).toBe(false);
  });

  test("acknowledgeExistingDb bypasses the refusal", async () => {
    await ctx.write(".env.example", "DATABASE_URL=postgres://existing/app\n");

    await dbModule.apply(ctx, { acknowledgeExistingDb: true });
    expect(await ctx.exists("packages/db/src/client.ts")).toBe(true);
  });

  test("re-applying db on an already-adopted project is unchanged (no false positive)", async () => {
    await dbModule.apply(ctx, {});
    recordModule(ctx.manifest, "db", dbModule.version, {});

    await dbModule.apply(ctx, {});
    expect(await ctx.exists("packages/db/src/client.ts")).toBe(true);
  });

  test("keeps drizzle-kit's output out of biome in either apply order, once", async () => {
    const ignore = "!packages/db/drizzle";
    await baseModule.apply(ctx, {});
    await dbModule.apply(ctx, {});
    expect(await ctx.exists("biome.json")).toBe(false);

    await biomeModule.apply(ctx, {});
    await dbModule.onSiblingApplied?.(ctx, {
      id: "biome",
      version: "0.1.0",
      answers: {},
    });
    recordModule(ctx.manifest, "db", dbModule.version, {});
    await dbModule.apply(ctx, {});
    expect(await readBiomeIncludes()).toEqual([
      "**",
      "!**/dist",
      "!**/node_modules",
      "!**/.turbo",
      "!**/.anbase",
      "!**/*.svg",
      ignore,
    ]);
    expect(await ctx.read("packages/db/drizzle.config.ts")).toContain(
      'out: "./drizzle"',
    );

    await dbModule.revert?.(ctx, {});
    expect(await readBiomeIncludes()).not.toContain(ignore);
  });
});

async function readBiomeIncludes(): Promise<string[] | undefined> {
  const config = JSON.parse(await ctx.read("biome.json")) as {
    files?: { includes?: string[] };
  };
  return config.files?.includes;
}

describe("backend", () => {
  test("builds the entry on @anbase/elysia and exports App", async () => {
    await backendModule.apply(ctx, {});
    const entry = await ctx.read("apps/backend/src/index.ts");
    expect(entry).toContain('createElysiaApp("bun"');
    expect(entry).toContain("export type App = typeof app;");
    expect(entry).toContain("requestIdPlugin");
    expect(await ctx.read(".env.example")).toContain("PORT=8080");
  });

  test("dev loads the workspace-root .env", async () => {
    await backendModule.apply(ctx, {});
    const pkg = await readJson("apps/backend/package.json");
    const scripts = pkg.scripts as Record<string, string>;
    expect(scripts.dev).toBe("bun --env-file=../../.env --watch src/index.ts");
  });

  test("Dockerfile.dev installs the whole workspace and runs from the backend dir", async () => {
    await backendModule.apply(ctx, {});
    const dockerfile = await ctx.read("apps/backend/Dockerfile.dev");
    expect(dockerfile).toContain(
      "COPY --parents package.json bun.lock bunfig.toml* apps/*/package.json packages/*/package.json ./",
    );
    expect(dockerfile).toContain(
      "RUN find . -maxdepth 1 \\( -name bunfig.toml -o -name bun.lock \\) -exec sed -i 's#http://127.0.0.1:4873/#http://host.docker.internal:4873/#g' {} +",
    );
    expect(dockerfile.indexOf("COPY --parents")).toBeLessThan(
      dockerfile.indexOf("RUN bun install --frozen-lockfile"),
    );
    expect(dockerfile).toContain("WORKDIR /app/apps/backend");

    await baseModule.apply(ctx, {});
    const root = await readJson("package.json");
    const bunVersion = String(root.packageManager).replace("bun@", "");
    expect(dockerfile).toContain(`FROM oven/bun:${bunVersion}-alpine`);

    const ignore = await ctx.read("apps/backend/Dockerfile.dev.dockerignore");
    const patterns = ignore.split("\n");
    expect(patterns).toContain("**/node_modules");
    expect(patterns).toContain(".env");
  });
});

describe("compose", () => {
  test("adds the backend service and gitignores volumes, but no datastore", async () => {
    await baseModule.apply(ctx, {});
    await composeModule.apply(ctx, {});
    const compose = await ctx.read("compose.yaml");
    expect(compose).toContain("apps/backend/Dockerfile.dev");
    expect(compose).toContain("host.docker.internal:host-gateway");
    expect(compose).not.toContain("postgres:17-alpine");
    expect(await ctx.read(".gitignore")).toContain("volumes/");

    await composeModule.revert?.(ctx, {});
    expect(await ctx.read("compose.yaml")).not.toContain(
      "apps/backend/Dockerfile.dev",
    );
  });
});

describe("db + compose wiring", () => {
  test("db contributes postgres and the backend's connection to compose", async () => {
    await baseModule.apply(ctx, {});
    await composeModule.apply(ctx, {});
    await dbModule.onSiblingApplied?.(ctx, {
      id: "compose",
      version: "0.1.0",
      answers: {},
    });

    const compose = await ctx.read("compose.yaml");
    expect(compose).toContain("postgres:17-alpine");
    expect(compose).toContain("- ./volumes/postgres:/var/lib/postgresql/data");
    expect(compose).toContain("condition: service_healthy");
    expect(compose).toContain(
      "DATABASE_URL: postgres://postgres:postgres@postgres:5432/app",
    );
    // The compose module's own key on the same service must survive the patch.
    expect(compose).toContain('PORT: "8080"');
  });

  test("removing compose takes db's contribution with it", async () => {
    await baseModule.apply(ctx, {});
    await composeModule.apply(ctx, {});
    const event = { id: "compose", version: "0.1.0", answers: {} };
    await dbModule.onSiblingApplied?.(ctx, event);
    await dbModule.onSiblingReverted?.(ctx, event);

    const compose = await ctx.read("compose.yaml");
    expect(compose).not.toContain("postgres:17-alpine");
    expect(compose).not.toContain("DATABASE_URL");
    expect(compose).not.toContain("depends_on");
    expect(compose).toContain('PORT: "8080"');
  });

  test("db applied onto an existing compose project wires it either way", async () => {
    await run(
      ctx,
      modulesByIds(["base", "biome", "anbase", "shared", "backend", "compose"]),
      {},
    );
    expect(await ctx.read("compose.yaml")).not.toContain("postgres:17-alpine");

    await run(ctx, modulesByIds(["base", "anbase", "shared", "db"]), {
      skipApplied: true,
      resolveModule: (id) => modulesByIds([id])[0],
    });
    expect(await ctx.read("compose.yaml")).toContain("postgres:17-alpine");
  });
});

describe("the api preset end to end (dry run)", () => {
  test("runs the full module set in topo order and records the manifest", async () => {
    const modules = modulesByIds([
      "base",
      "biome",
      "anbase",
      "shared",
      "db",
      "backend",
      "compose",
    ]);
    await run(ctx, modules, {});
    expect(Object.keys(ctx.manifest.modules).sort()).toEqual(
      ["anbase", "backend", "base", "biome", "compose", "db", "shared"].sort(),
    );
    expect(await ctx.exists("apps/backend/src/index.ts")).toBe(true);
    expect(await ctx.exists("packages/db/drizzle.config.ts")).toBe(true);
    expect(await ctx.exists("compose.yaml")).toBe(true);
  });
});

// Verbatim create-next-app 16.3.2 output for the flag set the client module
// passes, so the patchers are tested against the shape they actually meet.
const GENERATED_PKG = {
  name: "client",
  version: "0.1.0",
  private: true,
  scripts: { dev: "next dev", build: "next build", start: "next start" },
  dependencies: { next: "16.3.2", react: "19.2.8", "react-dom": "19.2.8" },
  devDependencies: {
    "@tailwindcss/postcss": "^4",
    "babel-plugin-react-compiler": "1.0.0",
    tailwindcss: "^4",
    typescript: "^5",
  },
};

const GENERATED_NEXT_CONFIG = `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
};

export default nextConfig;
`;

const GENERATED_GLOBALS = `@import "tailwindcss";

:root {
  --background: #ffffff;
  --foreground: #171717;
}

@media (prefers-color-scheme: dark) {
  :root {
    --background: #0a0a0a;
    --foreground: #ededed;
  }
}
`;

const GENERATED_LAYOUT = `import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Create Next App",
  description: "Generated by create next app",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={\`\${geistSans.variable} h-full antialiased\`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
`;

async function generatedNextApp(): Promise<void> {
  await ctx.write(
    "apps/client/package.json",
    `${JSON.stringify(GENERATED_PKG, null, 2)}\n`,
  );
  await ctx.write("apps/client/next.config.ts", GENERATED_NEXT_CONFIG);
  await ctx.write("apps/client/src/app/globals.css", GENERATED_GLOBALS);
  await ctx.write("apps/client/src/app/layout.tsx", GENERATED_LAYOUT);
}

describe("client", () => {
  test("claims the generated app and routes its config through @anbase/next", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await clientModule.apply(ctx, {});

    const pkg = await readJson("apps/client/package.json");
    expect(pkg.name).toBe("@demo/client");
    const scripts = pkg.scripts as Record<string, string>;
    expect(scripts.typecheck).toBe("next typegen && tsc --noEmit");
    // The root .env carries the backend's PORT, which `next dev` would bind.
    expect(scripts.dev).toBe("bun --env-file=../../.env next dev -p 3000");
    expect(scripts.build).toBe("bun --env-file=../../.env next build");
    expect(scripts.start).toBe("bun --env-file=../../.env next start -p 3000");
    // A second typescript copy makes bun resolve duplicate elysia instances,
    // which breaks Eden's treaty<App> type identity.
    expect(
      (pkg.devDependencies as Record<string, string>).typescript,
    ).toBeUndefined();

    const config = await ctx.read("apps/client/next.config.ts");
    expect(config).toContain('from "@anbase/next"');
    expect(config).toContain("withPreset(nextConfig)");
    expect(config).toContain("reactCompiler: true");
    expect(await ctx.read(".env.example")).toContain(
      "NEXT_PUBLIC_API_URL=http://localhost:8080",
    );
  });

  test("writes no rewrites() by default", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await clientModule.apply(ctx, {});

    expect(await ctx.read("apps/client/next.config.ts")).not.toContain(
      "rewrites",
    );
  });

  test("writes a same-origin /api rewrite when sameOriginApiProxy is on", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await clientModule.apply(ctx, { sameOriginApiProxy: true });

    const config = await ctx.read("apps/client/next.config.ts");
    expect(config).toContain("rewrites() {");
    expect(config).toContain(
      'const apiOrigin = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";',
    );
    expect(config).toContain(
      `{ source: "/api/:path*", destination: \`\${apiOrigin}/api/:path*\` }`,
    );
  });

  test("re-apply leaves an already-wrapped config alone", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await clientModule.apply(ctx, {});
    const once = await ctx.read("apps/client/next.config.ts");
    await clientModule.apply(ctx, {});
    expect(await ctx.read("apps/client/next.config.ts")).toBe(once);
  });

  test("gives a dev script generated without a port the explicit web port", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await ctx.patchPkg("apps/client", (pkg) => {
      pkg.scripts = {
        ...pkg.scripts,
        dev: "bun --env-file=../../.env next dev",
      };
    });
    await clientModule.apply(ctx, {});

    const scripts = (await readJson("apps/client/package.json"))
      .scripts as Record<string, string>;
    expect(scripts.dev).toBe("bun --env-file=../../.env next dev -p 3000");
  });

  test("leaves a dev or build script the project already changed", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await ctx.patchPkg("apps/client", (pkg) => {
      pkg.scripts = { ...pkg.scripts, dev: "next dev --turbopack" };
    });
    await clientModule.apply(ctx, {});
    await clientModule.apply(ctx, {});

    const scripts = (await readJson("apps/client/package.json"))
      .scripts as Record<string, string>;
    expect(scripts.dev).toBe("next dev --turbopack");
    expect(scripts.build).toBe("bun --env-file=../../.env next build");
  });

  test("turns biome's tailwind parsing on in either apply order, off on revert", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await clientModule.apply(ctx, {});
    expect(await readBiomeTailwind()).toBeUndefined();

    // biome arriving second: the sibling hook does the wiring.
    await biomeModule.apply(ctx, {});
    await clientModule.onSiblingApplied?.(ctx, {
      id: "biome",
      version: "0.1.0",
      answers: {},
    });
    expect(await readBiomeTailwind()).toBe(true);

    await clientModule.revert?.(ctx, {});
    expect(await readBiomeTailwind()).toBeUndefined();
    expect(await ctx.exists("apps/client")).toBe(false);
  });
});

async function readBiomeTailwind(): Promise<boolean | undefined> {
  if (!(await ctx.exists("biome.json"))) return undefined;
  const config = JSON.parse(await ctx.read("biome.json")) as {
    css?: { parser?: { tailwindDirectives?: boolean } };
  };
  return config.css?.parser?.tailwindDirectives;
}

describe("ui", () => {
  test("replaces the generated stylesheet with the token-backed one", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await uiModule.apply(ctx, {});

    const css = await ctx.read("apps/client/src/app/globals.css");
    expect(css).toContain('@import "@anbase/ui/tokens.css";');
    expect(css).toContain("@custom-variant dark (&:where(.dark, .dark *));");
    // Both candidate paths are written unconditionally - whichever one the
    // active bun --linker layout resolves is the one that matters, and an
    // unmatched @source is Tailwind's own silent no-op either way.
    expect(css).toContain(
      '@source "../../node_modules/@anbase/components/dist";',
    );
    expect(css).toContain(
      '@source "../../../../node_modules/@anbase/components/dist";',
    );
    // create-next-app's own palette would otherwise win the cascade over the
    // tokens and pin the app to prefers-color-scheme.
    expect(css).not.toContain("@media (prefers-color-scheme");
    expect(css).not.toContain("#171717");
  });

  test("revert drops the token import and the source line, keeping the sheet", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await uiModule.apply(ctx, {});
    await uiModule.revert?.(ctx, {});

    const css = await ctx.read("apps/client/src/app/globals.css");
    expect(css).toContain('@import "tailwindcss";');
    expect(css).not.toContain("@anbase/ui/tokens.css");
    expect(css).not.toContain("@anbase/components/dist");
  });
});

describe("tailwind sources", () => {
  test("a stylesheet with nothing to anchor to is left untouched", async () => {
    const css = "body { color: red; }\n";
    await ctx.write("apps/client/src/app/globals.css", css);
    await addTailwindSource(ctx, "@anbase/components");
    expect(await ctx.read("apps/client/src/app/globals.css")).toBe(css);
  });

  test("warns when neither candidate dist directory resolves on disk", async () => {
    const warnings: string[] = [];
    const liveCtx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "disk",
    });
    liveCtx.log.warn = (message: string) => warnings.push(message);

    await liveCtx.write(
      "apps/client/src/app/globals.css",
      '@import "tailwindcss";\n',
    );
    await addTailwindSource(liveCtx, "@anbase/components");

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      "apps/client/node_modules/@anbase/components/dist",
    );
    expect(warnings[0]).toContain("node_modules/@anbase/components/dist");
  });

  test("does not warn once the package resolves under either layout", async () => {
    const warnings: string[] = [];
    const liveCtx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "disk",
    });
    liveCtx.log.warn = (message: string) => warnings.push(message);

    await liveCtx.write(
      "apps/client/src/app/globals.css",
      '@import "tailwindcss";\n',
    );
    await liveCtx.write(
      "node_modules/@anbase/components/dist/index.js",
      "export {};\n",
    );
    await addTailwindSource(liveCtx, "@anbase/components");

    expect(warnings).toHaveLength(0);
  });
});

describe("query", () => {
  test("provider reads the SSR-safe client and wraps the layout", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await queryModule.apply(ctx, {});

    const provider = await ctx.read(
      "apps/client/src/providers/query-provider.tsx",
    );
    expect(provider).toContain('"use client";');
    expect(provider).toContain('getQueryClient } from "@anbase/query"');

    const layout = await ctx.read("apps/client/src/app/layout.tsx");
    expect(layout).toContain("<QueryProvider>{children}</QueryProvider>");

    await queryModule.revert?.(ctx, {});
    expect(
      await ctx.exists("apps/client/src/providers/query-provider.tsx"),
    ).toBe(false);
  });
});

describe("forms", () => {
  test("registers @anbase/forms with the class scanner, and unregisters it", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await uiModule.apply(ctx, {});
    await formsModule.apply(ctx, {});

    const css = await ctx.read("apps/client/src/app/globals.css");
    expect(css).toContain("@anbase/forms/dist");

    await formsModule.revert?.(ctx, {});
    const after = await ctx.read("apps/client/src/app/globals.css");
    expect(after).not.toContain("@anbase/forms/dist");
    expect(after).toContain("@anbase/components/dist");
  });
});

describe("theme", () => {
  test("wires next-themes on the class strategy and silences the html mismatch", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await themeModule.apply(ctx, {});

    const provider = await ctx.read(
      "apps/client/src/providers/theme-provider.tsx",
    );
    expect(provider).toContain('attribute="class"');

    const layout = await ctx.read("apps/client/src/app/layout.tsx");
    expect(layout).toContain("<ThemeProvider>{children}</ThemeProvider>");
    expect(layout).toContain("<html suppressHydrationWarning");
  });

  test("suppressHtmlHydrationWarning is idempotent and leaves foreign files alone", () => {
    const once = suppressHtmlHydrationWarning(GENERATED_LAYOUT);
    expect(suppressHtmlHydrationWarning(once)).toBe(once);
    expect(suppressHtmlHydrationWarning("export const x = 1;")).toBe(
      "export const x = 1;",
    );
  });

  test("suppressHtmlHydrationWarning still patches <html> when <body> already has one", () => {
    // The already-applied check has to read the <html> tag, not the file: a
    // layout suppressing on <body> would otherwise be skipped and keep the
    // hydration mismatch this attribute exists to prevent.
    const layout = `export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
`;

    expect(suppressHtmlHydrationWarning(layout)).toContain(
      '<html suppressHydrationWarning lang="en">',
    );
  });
});

describe("i18n", () => {
  test("writes the locale seam and patches the layout for RTL", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await i18nModule.apply(ctx, {});

    expect(await ctx.read("apps/client/src/i18n/config.ts")).toContain(
      'LOCALES = ["en", "ar"]',
    );
    expect(await ctx.exists("apps/client/messages/ar.json")).toBe(true);

    // Wraps whatever the config already exported - here the raw generator
    // output, since this test applies i18n without the client module.
    const config = await ctx.read("apps/client/next.config.ts");
    expect(config).toContain("export default withNextIntl(nextConfig);");
    expect(config).toContain("createNextIntlPlugin()");

    const layout = await ctx.read("apps/client/src/app/layout.tsx");
    expect(layout).toContain("export default async function RootLayout(");
    expect(layout).toContain("const locale = (await getLocale()) as Locale;");
    expect(layout).toContain('dir={isRtl(locale) ? "rtl" : "ltr"}');
    expect(layout).toContain("<NextIntlClientProvider>");
  });

  test("keeps a customized next.config.ts instead of overwriting it", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    // What a project adds after scaffolding, none of it recoverable if the
    // module writes its own template over the file.
    await ctx.write(
      "apps/client/next.config.ts",
      `import { withPreset } from "@anbase/next";

const nextConfig = {
  reactCompiler: true,
  output: "standalone",
  images: { remotePatterns: [{ hostname: "cdn.example.com" }] },
};

export default withPreset(nextConfig);
`,
      { overwrite: true },
    );

    await i18nModule.apply(ctx, {});

    const config = await ctx.read("apps/client/next.config.ts");
    expect(config).toContain('output: "standalone"');
    expect(config).toContain("cdn.example.com");
    expect(config).toContain("createNextIntlPlugin");
    expect(config).toContain(
      "export default withNextIntl(withPreset(nextConfig));",
    );
  });

  test("wrapNextConfigWithIntl is idempotent and refuses a config it cannot wrap", () => {
    const config = `import { withPreset } from "@anbase/next";

const nextConfig = { reactCompiler: true };

export default withPreset(nextConfig);
`;
    const once = wrapNextConfigWithIntl(config);
    expect(once).not.toBeNull();
    expect(wrapNextConfigWithIntl(once as string)).toBe(once as string);
    expect(wrapNextConfigWithIntl("const x = 1;\n")).toBeNull();
  });

  test("patchLayoutForIntl refuses a layout that renders children indirectly", () => {
    const layout = `import type { Metadata } from "next";

export const metadata: Metadata = { title: "x" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  const content = children;
  return (
    <html lang="en">
      <body>{content}</body>
    </html>
  );
}
`;
    // wrapLayoutWithProvider would throw here; the documented contract is null.
    expect(patchLayoutForIntl(layout)).toBeNull();
  });

  test("patchLayoutForIntl is idempotent and refuses an unrecognized layout", () => {
    const once = patchLayoutForIntl(GENERATED_LAYOUT);
    expect(once).not.toBeNull();
    expect(patchLayoutForIntl(once as string)).toBe(once as string);
    expect(patchLayoutForIntl("export default function Other() {}")).toBeNull();
  });
});

describe("provider composition", () => {
  test("three modules wrapping the same layout nest instead of colliding", async () => {
    await baseModule.apply(ctx, {});
    await generatedNextApp();
    await themeModule.apply(ctx, {});
    await queryModule.apply(ctx, {});
    await i18nModule.apply(ctx, {});

    const layout = await ctx.read("apps/client/src/app/layout.tsx");
    expect(layout).toContain(
      "<ThemeProvider><QueryProvider><NextIntlClientProvider>{children}</NextIntlClientProvider></QueryProvider></ThemeProvider>",
    );
  });
});

describe("eden", () => {
  test("gives the backend an entry and types the client off it", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await generatedNextApp();
    await edenModule.apply(ctx, {});

    const backendPkg = await readJson("apps/backend/package.json");
    expect(backendPkg.exports).toEqual({ ".": "./src/index.ts" });

    const client = await ctx.read("apps/client/src/lib/api-client.ts");
    expect(client).toContain('import type { App } from "@demo/backend";');
    expect(client).toContain("treaty<App>(baseUrl)");

    await edenModule.revert?.(ctx, {});
    expect(await ctx.exists("apps/client/src/lib/api-client.ts")).toBe(false);
  });

  test("reads the backend's real package name instead of assuming <scope>/backend", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await ctx.patchPkg("apps/backend", (pkg) => {
      pkg.name = "@demo/api";
    });
    await generatedNextApp();
    await edenModule.apply(ctx, {});

    const client = await ctx.read("apps/client/src/lib/api-client.ts");
    expect(client).toContain('import type { App } from "@demo/api";');
    expect(client).not.toContain("@demo/backend");

    await edenModule.revert?.(ctx, {});
    expect(await ctx.exists("apps/client/src/lib/api-client.ts")).toBe(false);
  });

  test("fails with the real reason when the backend has no package.json", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await generatedNextApp();

    await expect(edenModule.apply(ctx, {})).rejects.toThrow(
      "No package.json at",
    );
  });
});

describe("auth", () => {
  test("mounts on the routes barrel and exports the generated schema", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await dbModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await generatedNextApp();
    await authModule.apply(ctx, {});

    const config = await ctx.read("apps/backend/src/lib/auth.ts");
    expect(config).toContain(
      'drizzleAdapter(database.db, {\n    provider: "pg",\n    transaction: true,\n  })',
    );
    expect(config).toContain("trustedOrigins: config.cors.origins");
    expect(config).toContain(
      'import { emailOTP, magicLink } from "better-auth/plugins";',
    );
    expect(config).toContain('import { sendAuthEmail } from "./auth-email";');
    expect(config).toContain("socialProviders: socialProviders()");

    const authEmail = await ctx.read("apps/backend/src/lib/auth-email.ts");
    expect(authEmail).toContain(
      'logger.warn(\n    { subject, transport: "none" },',
    );
    expect(authEmail).toContain('from "@demo/shared/config"');
    expect(authEmail).not.toContain("console.");
    expect(authEmail).not.toMatch(/\bto\b[,}]/);
    expect(authEmail).not.toContain('from "./email"');

    const client = await ctx.read("apps/client/src/lib/auth-client.ts");
    expect(client).toContain(
      'import { emailOTPClient, magicLinkClient } from "better-auth/client/plugins";',
    );
    expect(client).toContain(
      "plugins: [emailOTPClient(), magicLinkClient(), ...appAuthClient.plugins]",
    );

    const port = await ctx.read("apps/client/src/lib/auth-port.ts");
    expect(port).toContain('import type { AuthPort } from "@anbase/auth-ui";');
    expect(port).toContain("authClient.signIn.email(");
    expect(port).toContain("authClient.signUp.email(");
    expect(port).toContain("authClient.emailOtp.sendVerificationOtp(");
    expect(port).toContain("authClient.signIn.emailOtp(");
    expect(port).toContain("authClient.signIn.magicLink(");
    expect(port).toContain("authClient.signIn.social(");

    const providerFile = await ctx.read(
      "apps/client/src/providers/auth-port-provider.tsx",
    );
    expect(providerFile).toContain(
      "<AuthConfigProvider value={config}>{children}</AuthConfigProvider>",
    );
    expect(providerFile).toContain(
      "const config = useMemo(() => authConfigFor(locale), [locale]);",
    );
    expect(providerFile).toContain("<PortProvider value={authPort}>");
    expect(port).toContain(
      "signOut: async () => toResult(await authClient.signOut()),",
    );

    const authConfig = await ctx.read("apps/client/src/lib/auth-config.ts");
    expect(authConfig).toContain(
      "export function authConfigFor(locale?: string): AuthConfig {",
    );
    expect(authConfig).toContain(
      'import { isSafeRedirectTarget } from "@anbase/next";',
    );
    expect(authConfig).toContain("redirect: { isSafe: isSafeRedirectTarget }");

    const layout = await ctx.read("apps/client/src/app/layout.tsx");
    expect(layout).toContain(
      'import { AuthPortProvider } from "@/providers/auth-port-provider";',
    );
    expect(layout).toContain("<AuthPortProvider>{children}</AuthPortProvider>");

    const routes = await ctx.read("apps/backend/src/routes/auth.ts");
    expect(routes).toContain('new Elysia().all(\n  "/api/auth/*",');
    expect(routes).toContain(
      'headers.set("access-control-allow-credentials", "true");',
    );
    expect(routes).not.toContain("@elysiajs/cors");

    const barrel = await ctx.read("apps/backend/src/routes/index.ts");
    expect(barrel).toContain('import { authRoutes } from "./auth";');
    expect(barrel).toContain("new Elysia().use(authRoutes)");
    // The healthz route the backend module owns must survive the mount.
    expect(barrel).toContain("/healthz");

    expect(await ctx.read("packages/db/src/schemas/index.ts")).toContain(
      'export * from "./auth";',
    );
    expect(await ctx.read(".env.example")).toContain("BETTER_AUTH_SECRET=");
    expect(await ctx.read(".env.example")).toContain("GOOGLE_CLIENT_ID=");

    await authModule.revert?.(ctx, {});
    expect(await ctx.exists("apps/backend/src/lib/auth.ts")).toBe(false);
    expect(await ctx.exists("apps/backend/src/lib/auth-email.ts")).toBe(false);
    expect(await ctx.exists("apps/client/src/lib/auth-port.ts")).toBe(false);
    expect(await ctx.exists("apps/client/src/lib/auth-config.ts")).toBe(false);
    expect(
      await ctx.exists("apps/client/src/providers/auth-port-provider.tsx"),
    ).toBe(false);
    expect(await ctx.read("packages/db/src/schemas/index.ts")).not.toContain(
      'export * from "./auth";',
    );
    expect(await ctx.read(".env.example")).toContain("# BETTER_AUTH_SECRET=");
    expect(await ctx.read(".env.example")).toContain("# GOOGLE_CLIENT_ID=");
  });

  test("wires the real email transport when the email module is already applied", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await dbModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await emailModule.apply(ctx, {});
    await generatedNextApp();
    await authModule.apply(ctx, {});

    const authEmail = await ctx.read("apps/backend/src/lib/auth-email.ts");
    expect(authEmail).toContain('import { email } from "./email";');
    expect(authEmail).toContain("await email.send({ to, subject, html });");
  });

  test("wires the real email transport reactively when email is applied after auth", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await dbModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await generatedNextApp();
    await authModule.apply(ctx, {});
    expect(await ctx.read("apps/backend/src/lib/auth-email.ts")).toContain(
      'transport: "none"',
    );

    await emailModule.apply(ctx, {});
    await authModule.onSiblingApplied?.(ctx, {
      id: "email",
      version: "0.1.0",
      answers: {},
    });

    const authEmail = await ctx.read("apps/backend/src/lib/auth-email.ts");
    expect(authEmail).toContain('import { email } from "./email";');
    expect(authEmail).not.toContain('transport: "none"');
  });

  test("mountAuthRoutes is idempotent and refuses an unrecognized barrel", () => {
    const barrel = `import { Elysia } from "elysia";

export const routes = new Elysia().get("/healthz", () => ({ status: "ok" }));
`;
    const once = mountAuthRoutes(barrel);
    expect(once).not.toBeNull();
    expect(mountAuthRoutes(once as string)).toBe(once as string);
    expect(mountAuthRoutes("export const routes = [];")).toBeNull();
  });

  test("mountAuthRoutes mounts on the exported chain, never an earlier sub-app", () => {
    // Anchoring on the first `new Elysia()` anywhere would attach auth to
    // `internal` - a sub-app that is never served - and still report success.
    const barrel = `import { Elysia } from "elysia";

const internal = new Elysia().get("/debug", () => "debug");

export const routes = new Elysia().get("/healthz", () => ({ status: "ok" }));
`;

    const mounted = mountAuthRoutes(barrel);

    expect(mounted).toContain(
      "export const routes = new Elysia().use(authRoutes)",
    );
    expect(mounted).toContain('const internal = new Elysia().get("/debug"');
    expect(mounted).not.toContain("const internal = new Elysia().use");
  });

  test("mountAuthRoutes refuses a barrel that no longer exports the generated chain", () => {
    const barrel = `import { Elysia } from "elysia";

const app = new Elysia().get("/healthz", () => ({ status: "ok" }));

export { app as routes };
`;

    expect(mountAuthRoutes(barrel)).toBeNull();
  });

  test("sets no OAuth redirectURI when the client has no same-origin proxy", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await dbModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await generatedNextApp();
    await clientModule.apply(ctx, {});
    recordModule(ctx.manifest, "client", clientModule.version, {});

    await authModule.apply(ctx, {});

    const config = await ctx.read("apps/backend/src/lib/auth.ts");
    expect(config).not.toContain("redirectURI");
    expect(config).not.toContain("WEB_APP_URL");
    expect(await ctx.read(".env.example")).not.toContain("WEB_APP_URL");
  });

  test("targets the web app's own origin for OAuth when the client proxies /api same-origin", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await dbModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await generatedNextApp();
    await clientModule.apply(ctx, { sameOriginApiProxy: true });
    recordModule(ctx.manifest, "client", clientModule.version, {
      sameOriginApiProxy: true,
    });

    await authModule.apply(ctx, {});

    const config = await ctx.read("apps/backend/src/lib/auth.ts");
    expect(config).toContain(
      'WEB_APP_URL: z.string().default("http://localhost:3000"),',
    );
    expect(config).toContain(
      'redirectURI: publishedUrl(\n            "oauthCallback",\n            "/api/auth/callback/google",\n            env.WEB_APP_URL,\n          ),',
    );
    expect(await ctx.read(".env.example")).toContain("WEB_APP_URL=");

    await authModule.revert?.(ctx, {});
    expect(await ctx.read(".env.example")).toContain("# WEB_APP_URL=");
  });

  async function applyAuthPrerequisites(): Promise<void> {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await dbModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await generatedNextApp();
  }

  test("a passwordless methods answer turns email/password off and drops Google", async () => {
    await applyAuthPrerequisites();
    await authModule.apply(ctx, { methods: ["emailCode", "emailLink"] });

    const config = await ctx.read("apps/backend/src/lib/auth.ts");
    expect(config).toContain("emailAndPassword: { enabled: false }");
    expect(config).toContain(
      'import { emailOTP, magicLink } from "better-auth/plugins";',
    );
    expect(config).toContain(`  disabledPaths: [
    "/sign-in/email",
    "/sign-up/email",
    "/request-password-reset",
    "/reset-password",
    "/verify-password",
    "/change-password",
    "/email-otp/request-password-reset",
    "/forget-password/email-otp",
    "/email-otp/reset-password",
  ],`);
    expect(config).not.toContain("socialProviders");
    expect(config).not.toContain("GOOGLE_CLIENT_ID");
    expect(config).not.toContain("loadEnv");
    expect(await ctx.read(".env.example")).not.toContain("GOOGLE_CLIENT_ID");

    const port = await ctx.read("apps/client/src/lib/auth-port.ts");
    expect(port).not.toContain("password:");
    expect(port).not.toContain("social:");
    expect(port).not.toContain("notEnabled");
    expect(port).not.toContain("authClient.signIn.email(");
    expect(port).toContain("authClient.signIn.emailOtp(");
  });

  test("a password-only methods answer generates no email plugins or delivery", async () => {
    await applyAuthPrerequisites();
    await authModule.apply(ctx, { methods: ["password"] });

    const config = await ctx.read("apps/backend/src/lib/auth.ts");
    expect(config).toContain("emailAndPassword: { enabled: true }");
    expect(config).not.toContain("disabledPaths");
    expect(config).not.toContain("better-auth/plugins");
    expect(config).not.toContain("sendAuthEmail");
    expect(config).toContain("  plugins: [\n    ...appAuth.plugins,\n  ],");
    expect(await ctx.exists("apps/backend/src/lib/auth-email.ts")).toBe(false);

    const client = await ctx.read("apps/client/src/lib/auth-client.ts");
    expect(client).not.toContain("better-auth/client/plugins");
    expect(client).toContain("plugins: [...appAuthClient.plugins]");
  });

  test("the default answer generates every AuthPort group", async () => {
    await applyAuthPrerequisites();
    await authModule.apply(ctx, {});

    const port = await ctx.read("apps/client/src/lib/auth-port.ts");
    for (const group of ["password:", "emailCode:", "emailLink:", "social:"]) {
      expect(port).toContain(group);
    }
  });

  test("rejects an empty or unknown methods answer", async () => {
    await applyAuthPrerequisites();
    await expect(authModule.apply(ctx, { methods: [] })).rejects.toThrow(
      "at least one sign-in method",
    );
    await expect(
      authModule.apply(ctx, {
        methods: ["passkey"] as unknown as AuthMethod[],
      }),
    ).rejects.toThrow("unknown sign-in method(s) passkey");
  });
});
describe("the web preset end to end (dry run)", () => {
  test("runs every frontend module in topo order", async () => {
    const modules = modulesByIds([
      "base",
      "biome",
      "anbase",
      "client",
      "ui",
      "query",
      "forms",
      "theme",
      "i18n",
    ]);
    // The generator is an exec, which a dry-run ctx skips, so the app it
    // would have produced is laid down first.
    await ctx.ensureDir("apps");
    await generatedNextApp();
    await run(ctx, modules, {});

    expect(Object.keys(ctx.manifest.modules).sort()).toEqual([
      "anbase",
      "base",
      "biome",
      "client",
      "forms",
      "i18n",
      "query",
      "theme",
      "ui",
    ]);
    const css = await ctx.read("apps/client/src/app/globals.css");
    expect(css).toContain("@anbase/ui/tokens.css");
    expect(css).toContain("@anbase/components/dist");
    expect(css).toContain("@anbase/forms/dist");
    expect(await readBiomeTailwind()).toBe(true);
  });
});

describe("cache", () => {
  test("wires the redis adapter and contributes its compose service", async () => {
    await baseModule.apply(ctx, {});
    await composeModule.apply(ctx, {});
    await cacheModule.apply(ctx, {});
    await cacheModule.onSiblingApplied?.(ctx, {
      id: "compose",
      version: "0.1.0",
      answers: {},
    });

    const client = await ctx.read("apps/backend/src/lib/cache.ts");
    expect(client).toContain('redisCache({ provider: "bun"');
    expect(client).toContain("loadEnv(");

    const compose = await ctx.read("compose.yaml");
    expect(compose).toContain("redis:8-alpine");
    expect(compose).toContain("- ./volumes/redis:/data");
    expect(compose).toContain("REDIS_URL: redis://redis:6379");
    expect(await ctx.read(".env.example")).toContain("REDIS_URL=");
  });

  test("removing it takes the redis service back out, leaving the rest of compose", async () => {
    await baseModule.apply(ctx, {});
    await composeModule.apply(ctx, {});
    await dbModule.onSiblingApplied?.(ctx, {
      id: "compose",
      version: "0.1.0",
      answers: {},
    });
    await cacheModule.apply(ctx, {});
    await cacheModule.onSiblingApplied?.(ctx, {
      id: "compose",
      version: "0.1.0",
      answers: {},
    });
    await cacheModule.revert?.(ctx, {});

    const compose = await ctx.read("compose.yaml");
    expect(compose).not.toContain("redis:8-alpine");
    expect(compose).not.toContain("REDIS_URL");
    // db's postgres contribution and compose's own key must survive.
    expect(compose).toContain("postgres:17-alpine");
    expect(compose).toContain('PORT: "8080"');
    expect(await ctx.read(".env.example")).toContain("# REDIS_URL=");
  });

  test("applied without compose, it fabricates no compose file", async () => {
    await baseModule.apply(ctx, {});
    await cacheModule.apply(ctx, {});
    // Contributing a service is the sibling hook's job; doing it in apply()
    // would conjure a compose.yaml holding nothing but redis.
    expect(await ctx.exists("compose.yaml")).toBe(false);

    await composeModule.apply(ctx, {});
    await cacheModule.onSiblingApplied?.(ctx, {
      id: "compose",
      version: "0.1.0",
      answers: {},
    });
    expect(await ctx.read("compose.yaml")).toContain("redis:8-alpine");
  });
});

describe("storage", () => {
  test("builds the S3 store on Bun's client, with no AWS SDK", async () => {
    await baseModule.apply(ctx, {});
    await storageModule.apply(ctx, {});

    const client = await ctx.read("apps/backend/src/lib/storage.ts");
    expect(client).toContain("s3CompatibleStore({");
    expect(client).not.toContain("@aws-sdk");
    const env = await ctx.read(".env.example");
    expect(env).toContain("S3_BUCKET=");
    expect(env).toContain("S3_REGION=auto");

    await storageModule.revert?.(ctx, {});
    expect(await ctx.exists("apps/backend/src/lib/storage.ts")).toBe(false);
    expect(await ctx.read(".env.example")).toContain("# S3_BUCKET=");
  });
});

describe("email", () => {
  test("defaults to the adapter that never sends", async () => {
    await baseModule.apply(ctx, {});
    await emailModule.apply(ctx, {});

    const client = await ctx.read("apps/backend/src/lib/email.ts");
    expect(client).toContain("createEmailPort(");
    expect(client).toContain('from "@demo/shared/config"');
    expect(client).toContain('.default("logging")');
    expect(client).toContain('z.discriminatedUnion("EMAIL_PROVIDER"');
    const example = await ctx.read(".env.example");
    expect(example).toContain("EMAIL_PROVIDER=logging");
    expect(example).toContain("EMAIL_TIMEOUT_MS=");
  });
});

describe("turborepo", () => {
  test("writes the current schema host and only reclaims its own scripts", async () => {
    await baseModule.apply(ctx, {});
    await turborepoModule.apply(ctx, {});

    const turbo = JSON.parse(await ctx.read("turbo.json")) as {
      $schema: string;
      tasks: Record<string, unknown>;
    };
    // turborepo.com/schema.json now redirects.
    expect(turbo.$schema).toBe("https://turborepo.dev/schema.json");
    expect(Object.keys(turbo.tasks)).toContain("build");

    await ctx.patchPkg(".", (pkg) => {
      pkg.scripts ??= {};
      pkg.scripts.dev = "bun run --filter='*' dev";
    });
    await turborepoModule.revert?.(ctx, {});

    const pkg = await readJson("package.json");
    const scripts = pkg.scripts as Record<string, string>;
    expect(scripts.build).toBeUndefined();
    expect(scripts.dev).toBe("bun run --filter='*' dev");
    expect(await ctx.exists("turbo.json")).toBe(false);
  });
});

describe("stripe", () => {
  test("mounts on the routes barrel with an async, signature-verifying webhook", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await stripeModule.apply(ctx, {});

    const client = await ctx.read("apps/backend/src/lib/stripe.ts");
    expect(client).toContain("new Stripe(key)");

    const routes = await ctx.read("apps/backend/src/routes/stripe.ts");
    expect(routes).toContain('.post(\n  "/api/webhooks/stripe"');
    // The sync form throws on Stripe's Bun (worker) build - only the async
    // form is safe here.
    expect(routes).toContain("constructEventAsync(");
    expect(routes).not.toContain("constructEvent(payload");

    const barrel = await ctx.read("apps/backend/src/routes/index.ts");
    expect(barrel).toContain('import { stripeRoutes } from "./stripe";');
    expect(barrel).toContain("new Elysia().use(stripeRoutes)");
    expect(barrel).toContain("/healthz");

    expect(await ctx.read(".env.example")).toContain("STRIPE_SECRET_KEY=");

    await stripeModule.revert?.(ctx, {});
    expect(await ctx.exists("apps/backend/src/lib/stripe.ts")).toBe(false);
    expect(await ctx.read(".env.example")).toContain("# STRIPE_SECRET_KEY=");
  });

  test("installs @stripe/stripe-js only when a client app exists", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await stripeModule.apply(ctx, {});
    expect(await ctx.exists("apps/client/package.json")).toBe(false);

    await generatedNextApp();
    await stripeModule.apply(ctx, {});
    // dry-run: bunAdd never writes package.json, so this only proves the
    // guard didn't throw when apps/client is present. The install itself is
    // covered by the runtime scaffold proof, not a dry-run unit test.
  });

  test("mountStripeRoutes is idempotent and refuses an unrecognized barrel", () => {
    const barrel = `import { Elysia } from "elysia";

export const routes = new Elysia().get("/healthz", () => ({ status: "ok" }));
`;
    const once = mountStripeRoutes(barrel);
    expect(once).not.toBeNull();
    expect(mountStripeRoutes(once as string)).toBe(once as string);
    expect(mountStripeRoutes("export const routes = [];")).toBeNull();
  });

  test("mountStripeRoutes mounts on the exported chain, never an earlier sub-app", () => {
    const barrel = `import { Elysia } from "elysia";

const internal = new Elysia().get("/debug", () => "debug");

export const routes = new Elysia().get("/healthz", () => ({ status: "ok" }));
`;

    const mounted = mountStripeRoutes(barrel);

    expect(mounted).toContain(
      "export const routes = new Elysia().use(stripeRoutes)",
    );
    expect(mounted).toContain('const internal = new Elysia().get("/debug"');
    expect(mounted).not.toContain("const internal = new Elysia().use");
  });
});

describe("polar", () => {
  test("mounts on the routes barrel with the Standard Webhooks verifier, no @polar-sh/elysia", async () => {
    await baseModule.apply(ctx, {});
    await anbaseModule.apply(ctx, {});
    await sharedModule.apply(ctx, {});
    await backendModule.apply(ctx, {});
    await polarModule.apply(ctx, {});

    const client = await ctx.read("apps/backend/src/lib/polar.ts");
    expect(client).toContain("new Polar({ accessToken, server })");

    const routes = await ctx.read("apps/backend/src/routes/polar.ts");
    expect(routes).toContain(
      'import { validateEvent, WebhookVerificationError } from "@polar-sh/sdk/webhooks";',
    );
    expect(routes).not.toContain("@polar-sh/elysia");

    const barrel = await ctx.read("apps/backend/src/routes/index.ts");
    expect(barrel).toContain('import { polarRoutes } from "./polar";');
    expect(barrel).toContain("new Elysia().use(polarRoutes)");
    expect(barrel).toContain("/healthz");

    expect(await ctx.read(".env.example")).toContain("POLAR_ACCESS_TOKEN=");

    await polarModule.revert?.(ctx, {});
    expect(await ctx.exists("apps/backend/src/lib/polar.ts")).toBe(false);
    expect(await ctx.read(".env.example")).toContain("# POLAR_ACCESS_TOKEN=");
  });

  test("mountPolarRoutes is idempotent and refuses an unrecognized barrel", () => {
    const barrel = `import { Elysia } from "elysia";

export const routes = new Elysia().get("/healthz", () => ({ status: "ok" }));
`;
    const once = mountPolarRoutes(barrel);
    expect(once).not.toBeNull();
    expect(mountPolarRoutes(once as string)).toBe(once as string);
    expect(mountPolarRoutes("export const routes = [];")).toBeNull();
  });

  test("mountPolarRoutes mounts on the exported chain, never an earlier sub-app", () => {
    const barrel = `import { Elysia } from "elysia";

const internal = new Elysia().get("/debug", () => "debug");

export const routes = new Elysia().get("/healthz", () => ({ status: "ok" }));
`;

    const mounted = mountPolarRoutes(barrel);

    expect(mounted).toContain(
      "export const routes = new Elysia().use(polarRoutes)",
    );
    expect(mounted).toContain('const internal = new Elysia().get("/debug"');
    expect(mounted).not.toContain("const internal = new Elysia().use");
  });
});

describe("stripe + polar conflict", () => {
  test("the real modules refuse to apply together in the same run", () => {
    expect(() => checkConflicts([stripeModule, polarModule])).toThrow();
  });

  test("adding polar onto an already-applied stripe is refused by the manifest check", () => {
    const manifest = {
      version: 1 as const,
      scope: "@test",
      appName: "test",
      preset: "empty",
      createdAt: "2026-05-02T00:00:00.000Z",
      modules: {
        stripe: { version: "0.1.0", appliedAt: "2026-05-02T00:00:00.000Z" },
      },
      files: {},
    };
    const resolve = (id: string) =>
      listBuiltInModules().find((m) => m.id === id);

    const conflicts = findManifestConflicts([polarModule], manifest, resolve);
    // Both real modules declare the conflict, so both directions fire -
    // unlike add.test.ts's one-sided fixtures, which only exercise one at a
    // time. Either entry alone is enough for `add` to refuse the install.
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts.every((c) => c.conflictsWith === "stripe")).toBe(true);
  });
});

describe("cloudflare-workers", () => {
  const TEMPLATES = "apps/client/node_modules/@opennextjs/cloudflare/templates";
  const WRANGLER_TEMPLATE = `{
\t"name": "<WORKER_NAME>",
\t"compatibility_date": "<COMPATIBILITY_DATE>",
\t"r2_buckets": [
\t\t{
\t\t\t"binding": "NEXT_INC_CACHE_R2_BUCKET",
\t\t\t"bucket_name": "<WORKER_NAME>-opennext-cache"
\t\t}
\t],
\t"images": {
\t\t// Enable image optimization
\t\t"binding": "IMAGES"
\t}
}
`;
  const OPEN_NEXT_TEMPLATE = `import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";

export default defineCloudflareConfig({
\tincrementalCache: r2IncrementalCache,
});
`;

  async function clientWithTemplates(): Promise<void> {
    await ctx.write(
      "apps/client/package.json",
      JSON.stringify({
        name: "@demo/client",
        dependencies: { next: "16.3.6" },
      }),
    );
    await ctx.write("apps/client/next.config.ts", "export default {};\n");
    await ctx.write(`${TEMPLATES}/wrangler.jsonc`, WRANGLER_TEMPLATE);
    await ctx.write(`${TEMPLATES}/open-next.config.ts`, OPEN_NEXT_TEMPLATE);
  }

  test("fills the shipped templates without an R2 bucket and wires the scripts", async () => {
    await clientWithTemplates();
    await cloudflareWorkersModule.apply(ctx, {});

    const wrangler = await ctx.read("apps/client/wrangler.jsonc");
    expect(wrangler).toContain('"name": "demo-client"');
    expect(wrangler).not.toContain("<COMPATIBILITY_DATE>");
    expect(wrangler).not.toContain("r2_buckets");
    expect(wrangler).toContain('"binding": "IMAGES"');

    const openNext = await ctx.read("apps/client/open-next.config.ts");
    expect(openNext).toContain("// import r2IncrementalCache");
    expect(openNext).toContain("// incrementalCache: r2IncrementalCache,");

    expect(await ctx.read("apps/client/next.config.ts")).toContain(
      "initOpenNextCloudflareForDev",
    );
    expect(await ctx.read("apps/client/.dev.vars")).toBe(
      "NEXTJS_ENV=development\n",
    );
    expect(await ctx.read("apps/client/public/_headers")).toContain(
      "/_next/static/*",
    );
    expect(await ctx.read("apps/client/.gitignore")).toContain(".open-next");
    const pkg = await readJson("apps/client/package.json");
    expect((pkg.scripts as Record<string, string>).deploy).toBe(
      "opennextjs-cloudflare build && opennextjs-cloudflare deploy --experimental-provision=false",
    );
    expect((pkg.scripts as Record<string, string>).upload).toBe(
      "opennextjs-cloudflare build && opennextjs-cloudflare upload --experimental-provision=false",
    );

    await cloudflareWorkersModule.revert?.(ctx, {});
    expect(await ctx.exists("apps/client/wrangler.jsonc")).toBe(false);
    const reverted = await readJson("apps/client/package.json");
    expect(
      (reverted.scripts as Record<string, string> | undefined)?.deploy,
    ).toBeUndefined();
  });

  test("deployScripts=false and images=false leave IaC and billing to the project", async () => {
    await clientWithTemplates();
    const answers = {
      ...defaultAnswers(cloudflareWorkersModule),
      deployScripts: false,
      images: false,
    };
    await cloudflareWorkersModule.apply(ctx, answers);

    const wrangler = await ctx.read("apps/client/wrangler.jsonc");
    expect(wrangler).not.toContain("images");
    expect(JSON.parse(wrangler.replace(/^\s*\/\/.*$/gm, ""))).toEqual({
      name: "demo-client",
      compatibility_date: expect.any(String),
      observability: { enabled: true },
    });

    const scripts = (await readJson("apps/client/package.json"))
      .scripts as Record<string, string>;
    expect(scripts.deploy).toBeUndefined();
    expect(scripts.upload).toBeUndefined();
    expect(scripts["build:worker"]).toBe("opennextjs-cloudflare build");
    expect(scripts.preview).toBe(
      "opennextjs-cloudflare build && opennextjs-cloudflare preview --port 8787",
    );

    await cloudflareWorkersModule.revert?.(ctx, answers);
    const reverted = await readJson("apps/client/package.json");
    expect(reverted.scripts).toBeUndefined();
  });

  test("re-applying leaves the next.config hook and ignores single", async () => {
    await clientWithTemplates();
    await cloudflareWorkersModule.apply(ctx, {});
    await cloudflareWorkersModule.apply(ctx, {});

    const nextConfig = await ctx.read("apps/client/next.config.ts");
    expect(nextConfig.split("initOpenNextCloudflareForDev")).toHaveLength(2);
    const ignore = await ctx.read("apps/client/.gitignore");
    expect(ignore.split(".open-next")).toHaveLength(2);
  });

  test("re-applying turns provisioning off in 0.3.0's deploy scripts, and leaves customised ones", async () => {
    await clientWithTemplates();
    await ctx.patchPkg("apps/client", (pkg) => {
      pkg.scripts = {
        deploy: "opennextjs-cloudflare build && opennextjs-cloudflare deploy",
        upload: "bun run build:ci && opennextjs-cloudflare upload",
      };
    });
    await cloudflareWorkersModule.apply(ctx, {});

    const scripts = (await readJson("apps/client/package.json"))
      .scripts as Record<string, string>;
    expect(scripts.deploy).toBe(
      "opennextjs-cloudflare build && opennextjs-cloudflare deploy --experimental-provision=false",
    );
    expect(scripts.upload).toBe(
      "bun run build:ci && opennextjs-cloudflare upload",
    );
  });

  test("fails loudly when the template changes shape instead of shipping an R2 binding", async () => {
    await clientWithTemplates();
    await ctx.write(
      `${TEMPLATES}/wrangler.jsonc`,
      '{ "name": "<WORKER_NAME>" }\n',
      { overwrite: true },
    );

    await expect(cloudflareWorkersModule.apply(ctx, {})).rejects.toThrow(
      "no longer has the expected r2_buckets block",
    );
  });

  test("fails with the fix when the package is not installed", async () => {
    await ctx.write(
      "apps/client/package.json",
      JSON.stringify({ name: "@demo/client" }),
    );
    await expect(cloudflareWorkersModule.apply(ctx, {})).rejects.toThrow(
      "is not installed; run `bun install` and re-apply",
    );
  });
});
