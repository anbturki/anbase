import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Answers, type Ctx, createCtx, run } from "@anbase/scaffold";
import { modulesByIds } from "../src/discovery";
import cloudflareWorkersModule from "../src/modules/cloudflare-workers";
import { DB_DEFAULTS, resolveCredentials } from "../src/modules/db";
import {
  DEFAULT_PORTS,
  localHost,
  resolveBindAddress,
  resolvePorts,
} from "../src/modules/ports";

const FULL = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
  "client",
  "eden",
  "cache",
  "auth",
  "backend-workers",
] as const;

const TEMPLATES = "apps/client/node_modules/@opennextjs/cloudflare/templates";

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-ports-"));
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

async function generatedNextApp(): Promise<void> {
  await ctx.write(
    "apps/client/package.json",
    JSON.stringify({
      name: "client",
      scripts: { dev: "next dev", build: "next build" },
      dependencies: { next: "16.3.6" },
    }),
  );
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await ctx.write(
    "apps/client/src/app/layout.tsx",
    `import "./globals.css";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
  );
  await ctx.write(
    `${TEMPLATES}/wrangler.jsonc`,
    `{\n\t"name": "<WORKER_NAME>",\n\t"compatibility_date": "<COMPATIBILITY_DATE>",\n\t"r2_buckets": [\n\t\t{}\n\t],\n\t"images": {\n\t\t"binding": "IMAGES"\n\t}\n}\n`,
  );
  await ctx.write(
    `${TEMPLATES}/open-next.config.ts`,
    `import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";\n{\n\tincrementalCache: r2IncrementalCache,\n}\n`,
  );
}

async function scaffold(base: Answers, db: Answers = {}): Promise<void> {
  await generatedNextApp();
  await run(ctx, modulesByIds([...FULL]), {
    answers: { base, db, client: { sameOriginApiProxy: true } },
  });
  await cloudflareWorkersModule.apply(ctx, {});
}

async function scripts(path: string): Promise<Record<string, string>> {
  const pkg = JSON.parse(await ctx.read(path)) as {
    scripts: Record<string, string>;
  };
  return pkg.scripts;
}

interface Expected {
  readonly web: number;
  readonly api: number;
  readonly postgres: number;
  readonly redis: number;
  readonly preview: number;
  readonly apiPreview: number;
  readonly bind: string;
  readonly host?: string;
  readonly db?: Readonly<Record<keyof typeof DB_DEFAULTS, string>>;
}

async function expectEverySlot(expected: Expected): Promise<void> {
  const { web, api, postgres, redis, preview, apiPreview, bind } = expected;
  const host = expected.host ?? "localhost";
  const db = expected.db ?? DB_DEFAULTS;

  const client = await scripts("apps/client/package.json");
  expect(client.dev).toBe(`bun --env-file=../../.env next dev -p ${web}`);
  expect(client.preview).toBe(
    `opennextjs-cloudflare build && opennextjs-cloudflare preview --port ${preview}`,
  );

  const backend = await scripts("apps/backend/package.json");
  expect(backend["dev:worker"]).toBe(
    `wrangler dev --port ${apiPreview} --env-file ../../.env`,
  );

  const env = await ctx.read(".env.example");
  expect(env).toContain(`\nPORT=${api}\n`);
  expect(env).toContain(`NEXT_PUBLIC_API_URL=http://${host}:${api}\n`);
  expect(env).toContain(`BETTER_AUTH_URL=http://${host}:${api}\n`);
  expect(env).toContain(`WEB_APP_URL=http://${host}:${web}\n`);
  expect(env).toContain(`TRUSTED_ORIGINS=http://${host}:${web}\n`);
  expect(env).toContain(
    `DATABASE_URL=postgres://${db.user}:${db.password}@${host}:${postgres}/${db.database}\n`,
  );
  expect(env).toContain(`REDIS_URL=redis://${host}:${redis}\n`);

  expect(await ctx.read("packages/shared/config/index.ts")).toContain(
    `.default(${api}),`,
  );
  expect(await ctx.read("apps/backend/Dockerfile.dev")).toContain(
    `EXPOSE ${api}\n`,
  );
  expect(await ctx.read("apps/client/next.config.ts")).toContain(
    `?? "http://${host}:${api}"`,
  );
  expect(await ctx.read("apps/client/src/lib/auth-client.ts")).toContain(
    `process.env.WEB_APP_URL ?? "http://${host}:${web}"`,
  );
  expect(await ctx.read("apps/client/src/lib/api-client.ts")).toContain(
    `?? "http://${host}:${api}"`,
  );
  expect(await ctx.read("apps/client/src/lib/sent-link-proxy.ts")).toContain(
    `?? "http://${host}:${api}"`,
  );
  expect(await ctx.read("apps/backend/src/lib/auth.ts")).toContain(
    `WEB_APP_URL: z.string().default("http://${host}:${web}"),`,
  );
  expect(await ctx.read("apps/backend/src/lib/cache.ts")).toContain(
    `.default("redis://${host}:${redis}")`,
  );

  const compose = await ctx.read("compose.yaml");
  expect(compose).toContain(`- ${bind}:${api}:${api}\n`);
  expect(compose).toContain(`PORT: "${api}"`);
  expect(compose).toContain(`- ${bind}:${postgres}:5432\n`);
  expect(compose).toContain(`- ${bind}:${redis}:6379\n`);
  expect(compose).toContain(
    `postgres://${db.user}:${db.password}@postgres:5432/${db.database}`,
  );
  expect(compose).toContain("redis://redis:6379");
}

describe("port layout", () => {
  test("no answers keeps today's ports, bound to 127.0.0.1", async () => {
    await scaffold({});
    await expectEverySlot({ ...DEFAULT_PORTS, bind: "127.0.0.1" });
  });

  test("a port block lands every slot at its offset", async () => {
    await scaffold({ portBlock: 3900 });
    await expectEverySlot({
      web: 3900,
      api: 3901,
      postgres: 3902,
      redis: 3903,
      preview: 3904,
      apiPreview: 3907,
      bind: "127.0.0.1",
    });
  });

  test("a slot answer overrides its block slot and the bind address is an answer", async () => {
    await scaffold({
      portBlock: 3900,
      apiPort: 4100,
      apiPreviewPort: 4200,
      bindAddress: "0.0.0.0",
    });
    await expectEverySlot({
      web: 3900,
      api: 4100,
      postgres: 3902,
      redis: 3903,
      preview: 3904,
      apiPreview: 4200,
      bind: "0.0.0.0",
    });
  });

  test("local URLs follow a bind address other than loopback or every interface", async () => {
    await scaffold({ portBlock: 3900, bindAddress: "127.0.0.2" });
    await expectEverySlot({
      web: 3900,
      api: 3901,
      postgres: 3902,
      redis: 3903,
      preview: 3904,
      apiPreview: 3907,
      bind: "127.0.0.2",
      host: "127.0.0.2",
    });
  });

  test("db credentials are answers used by the container, the backend and DATABASE_URL", async () => {
    const db = { user: "svc", password: "s3cr.et-1", database: "orders" };
    await scaffold({}, db);
    await expectEverySlot({ ...DEFAULT_PORTS, bind: "127.0.0.1", db });
    const compose = await ctx.read("compose.yaml");
    expect(compose).toContain("POSTGRES_USER: svc\n");
    expect(compose).toContain("POSTGRES_PASSWORD: s3cr.et-1\n");
    expect(compose).toContain("POSTGRES_DB: orders\n");
    expect(compose).toContain("pg_isready -h 127.0.0.1 -U svc");
  });

  test("base rejects an invalid block before anything is written", async () => {
    await expect(
      run(ctx, modulesByIds(["base"]), {
        answers: { base: { portBlock: 80 } },
      }),
    ).rejects.toThrow("portBlock must be from 1024 to 65528");
    expect(await ctx.exists("package.json")).toBe(false);
  });
});

describe("resolvePorts", () => {
  test("defaults are the ports scaffolds used before the block existed", () => {
    expect(resolvePorts({})).toEqual({
      web: 3000,
      api: 8080,
      postgres: 5432,
      redis: 6379,
      preview: 8787,
      apiPreview: 8788,
    });
    expect(resolveBindAddress({})).toBe("127.0.0.1");
  });

  test.each([
    [{ portBlock: 1023 }, "portBlock must be from 1024 to 65528"],
    [{ portBlock: 65529 }, "portBlock must be from 1024 to 65528"],
    [{ portBlock: 3900.5 }, "portBlock must be an integer"],
    [{ portBlock: "3900" }, "portBlock must be an integer"],
    [{ webPort: 65536 }, "webPort must be from 1024 to 65535"],
    [
      { portBlock: 3900, redisPort: 3901 },
      "api and redis both resolve to port 3901",
    ],
    [{ apiPort: 8788 }, "api and apiPreview both resolve to port 8788"],
  ])("rejects %p", (answers, message) => {
    expect(() => resolvePorts(answers)).toThrow(message);
  });

  test.each([
    ["127.0.0.1", "localhost"],
    ["0.0.0.0", "localhost"],
    ["127.0.0.2", "127.0.0.2"],
    ["192.168.1.20", "192.168.1.20"],
  ])(
    "bind address %p gives local URLs the host %p",
    async (bindAddress, host) => {
      await run(ctx, modulesByIds(["base"]), {
        answers: { base: { bindAddress } },
      });
      expect(localHost(ctx)).toBe(host);
    },
  );

  test("local URLs default to localhost when base recorded no bind address", async () => {
    await run(ctx, modulesByIds(["base"]), { answers: {} });
    expect(localHost(ctx)).toBe("localhost");
  });

  test("rejects a bind address that is not IPv4", () => {
    expect(() => resolveBindAddress({ bindAddress: "256.0.0.1" })).toThrow(
      "bindAddress must be an IPv4 address",
    );
  });
});

describe("resolveCredentials", () => {
  test("defaults are the credentials scaffolds used before they were answers", () => {
    expect(resolveCredentials({})).toEqual({
      user: "postgres",
      password: "postgres",
      database: "app",
    });
  });

  test.each([
    [{ user: "Admin" }, "db: user must be a lowercase Postgres identifier"],
    [
      { database: "1app" },
      "db: database must be a lowercase Postgres identifier",
    ],
    [
      { database: "a".repeat(64) },
      "db: database must be a lowercase Postgres identifier",
    ],
    [{ password: "p@ss" }, "db: password must be letters, digits"],
    [{ password: "" }, "db: password must be letters, digits"],
    [{ user: 7 }, "db: user must be"],
  ])("rejects %p", (answers, message) => {
    expect(() => resolveCredentials(answers)).toThrow(message);
  });
});

const MODULES_DIR = join(import.meta.dir, "../src/modules");

function sourceFiles(path: string): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const full = join(path, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });
}

async function linesMatching(
  pattern: RegExp,
  owner: string,
  platform: readonly string[] = [],
): Promise<string[]> {
  const offenders: string[] = [];
  for (const file of sourceFiles(MODULES_DIR)) {
    if (file.endsWith(owner)) continue;
    if (platform.some((path) => file.endsWith(path))) continue;
    const lines = (await Bun.file(file).text()).split("\n");
    lines.forEach((line, index) => {
      if (pattern.test(line)) offenders.push(`${file}:${index + 1}`);
    });
  }
  return offenders;
}

describe("port literals", () => {
  const PORT_LITERAL = new RegExp(
    `\\b(${Object.values(DEFAULT_PORTS).join("|")})\\b`,
  );

  // A hosted platform's own port is not a local port anyone chooses.
  const PLATFORM_PORT_FILES = ["/terraform/database/neon.ts"];

  test("only ports.ts names a port", async () => {
    expect(
      await linesMatching(PORT_LITERAL, "/ports.ts", PLATFORM_PORT_FILES),
    ).toEqual([]);
  });
});

describe("path literals", () => {
  test("only paths.ts spells the api mount in generated code", async () => {
    expect(await linesMatching(/["'`]\/api\b/, "/paths.ts")).toEqual([]);
  });

  test("only paths.ts names the shared package", async () => {
    expect(await linesMatching(/\}\/shared\b/, "/paths.ts")).toEqual([]);
  });

  test("only paths.ts names the adapter packages the Workers modules install", async () => {
    const adapters =
      /["'`]@(?:opennextjs\/cloudflare|anbase\/reverse-proxy)["'`]/;
    expect(await linesMatching(adapters, "/paths.ts")).toEqual([]);
  });
});
