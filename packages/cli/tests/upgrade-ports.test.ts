import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createGitMerger,
  createLogger,
  type Module,
  planUpgrade,
  readManifest,
  run,
} from "@anbase/scaffold";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { PRESETS } from "../src/presets";
import { outcomeExit } from "../src/results/command-io";

const CLIENT_PKG = "apps/client/package.json";
const TEMPLATES = "apps/client/node_modules/@opennextjs/cloudflare/templates";

// What create-next-app writes that later modules patch, plus the OpenNext
// templates cloudflare-workers reads from the installed package.
const INSTALLED_FILES: Record<string, string> = {
  [CLIENT_PKG]: `${JSON.stringify({
    name: "client",
    scripts: { dev: "next dev", build: "next build" },
    dependencies: { next: "16.3.6" },
  })}\n`,
  "apps/client/next.config.ts": "export default {};\n",
  "apps/client/src/app/globals.css": '@import "tailwindcss";\n',
  "apps/client/src/app/layout.tsx": `import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
  [`${TEMPLATES}/wrangler.jsonc`]:
    '{\n\t"name": "<WORKER_NAME>",\n\t"compatibility_date": "<COMPATIBILITY_DATE>",\n\t"r2_buckets": [\n\t\t{}\n\t],\n\t"images": {\n\t\t"binding": "IMAGES"\n\t}\n}\n',
  [`${TEMPLATES}/open-next.config.ts`]:
    'import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";\n{\n\tincrementalCache: r2IncrementalCache,\n}\n',
};

const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-upgrade-ports-"));
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function writeInstalledFiles(): Promise<typeof OK> {
  for (const [path, content] of Object.entries(INSTALLED_FILES)) {
    if (!existsSync(join(dir, path))) await Bun.write(join(dir, path), content);
  }
  return OK;
}

/** Offline init at the default port block: nothing a module runs executes. */
async function initDefaultBlock(modules: readonly Module[]): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async (_cmd, args) => {
    if (args.some((arg) => arg.startsWith("create-next-app"))) {
      return await writeInstalledFiles();
    }
    return OK;
  };
  await writeInstalledFiles();
  await run(ctx, modules);
}

const MODULES = modulesByIds([...PRESETS.full.modules, "cloudflare-workers"]);

function clientScripts(): Record<string, string> {
  const pkg = JSON.parse(readFileSync(join(dir, CLIENT_PKG), "utf8")) as {
    scripts: Record<string, string>;
  };
  return pkg.scripts;
}

describe("upgrade moves port-bearing scripts to new port answers", () => {
  test("the fixture starts on the default web and preview ports", async () => {
    await initDefaultBlock(MODULES);
    const scripts = clientScripts();
    expect(scripts.dev).toBe("bun --env-file=../../.env next dev -p 3000");
    expect(scripts.preview).toContain("--port 8787");
  });

  test("planUpgrade renders the dev and preview scripts, so they can be patched", async () => {
    await initDefaultBlock(MODULES);
    const manifest = await readManifest(dir);
    if (!manifest) throw new Error("no manifest");

    const plan = await planUpgrade({
      cwd: dir,
      manifest,
      modules: listBuiltInModules(),
      merger: createGitMerger(),
      format: noFormat,
      answers: { base: { portBlock: 3900 } },
    });
    const clientPkg = plan.patched.find((file) => file.path === CLIENT_PKG);
    const changes = (clientPkg?.changes ?? []).map((change) => ({
      key: change.path.join("."),
      op: change.op,
      next: change.next,
    }));
    expect(changes).toContainEqual({
      key: "scripts.dev",
      op: "update",
      next: "bun --env-file=../../.env next dev -p 3900",
    });
    expect(changes).toContainEqual({
      key: "scripts.preview",
      op: "update",
      next: "opennextjs-cloudflare build && opennextjs-cloudflare preview --port 3904",
    });
  });

  test("upgrade --answer base.portBlock=3900 --apply rewrites both scripts", async () => {
    await initDefaultBlock(MODULES);
    const code = await upgradeCommand({
      moduleIds: [],
      apply: true,
      adopt: [],
      keep: [],
      take: [],
      answers: ["base.portBlock=3900"],
      assumeDefaults: false,
      cwd: dir,
      modules: listBuiltInModules(),
      format: noFormat,
      formatWritten: noFormat,
      exec: async () => OK,
    }).then(outcomeExit);
    expect(code).toBe(0);
    const scripts = clientScripts();
    expect(scripts.dev).toBe("bun --env-file=../../.env next dev -p 3900");
    expect(scripts.preview).toBe(
      "opennextjs-cloudflare build && opennextjs-cloudflare preview --port 3904",
    );
  });

  test("a dev script the project changed is left alone", async () => {
    await initDefaultBlock(MODULES);
    const path = join(dir, CLIENT_PKG);
    const pkg = JSON.parse(readFileSync(path, "utf8"));
    pkg.scripts.dev = "next dev --turbo -p 4444";
    writeFileSync(path, JSON.stringify(pkg, null, 2));

    await upgradeCommand({
      moduleIds: [],
      apply: true,
      adopt: [],
      keep: [],
      take: [],
      answers: ["base.portBlock=3900"],
      assumeDefaults: false,
      cwd: dir,
      modules: listBuiltInModules(),
      format: noFormat,
      formatWritten: noFormat,
      exec: async () => OK,
    }).then(outcomeExit);
    expect(clientScripts().dev).toBe("next dev --turbo -p 4444");
  });
});
