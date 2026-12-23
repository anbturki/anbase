import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  createCtx,
  createLogger,
  type Module,
  readManifest,
  run,
} from "@anbase/scaffold";
import { addCommand } from "../src/commands/add";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { PRESETS } from "../src/presets";
import { outcomeExit } from "../src/results/command-io";
import { isAuthGenerate } from "./auth-cli-command";

// A scaffolded `full` project on disk, with drizzle-kit and better-auth's
// generator faked, and a snapshot a test says drizzle-kit has migrated.
const META = "packages/db/drizzle/meta";
const SCHEMA_OUTPUT = "packages/db/src/schemas/auth.ts";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const LAYOUT =
  'import "./globals.css";\n\nexport default function RootLayout({ children }: { children: React.ReactNode }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n';

export const CORE_TABLES = {
  user: ["id", "name", "email", "email_verified"],
  session: ["id", "token", "user_id"],
  account: ["id", "user_id"],
  verification: ["id", "identifier"],
  rate_limit: ["id", "key"],
};

export interface Call {
  readonly args: readonly string[];
}

export interface Project {
  readonly dir: string;
  readonly calls: Call[];
  init(modules?: readonly string[]): Promise<void>;
  migrate(tables: Record<string, readonly string[]>): void;
  upgrade(answers: string[], apply: boolean): Promise<number>;
  add(moduleId: string, answers: string[]): Promise<number>;
  tree(): Record<string, string>;
  recorded(keys: readonly string[]): Promise<unknown[]>;
  read(path: string): string;
  cleanup(): void;
}

export function createProject(): Project {
  const dir = mkdtempSync(join(tmpdir(), "anbase-auth-schema-"));
  const calls: Call[] = [];

  // drizzle-kit 0.31's `db:generate [--custom] --name=<n>`: a journal entry and its file.
  function generated(args: readonly string[]): void {
    const path = join(dir, META, "_journal.json");
    mkdirSync(join(dir, META), { recursive: true });
    const journal: { entries: { idx: number; tag: string }[] } = existsSync(
      path,
    )
      ? JSON.parse(readFileSync(path, "utf8"))
      : { entries: [] };
    const name = args.find((arg) => arg.startsWith("--name="))?.slice(7);
    const tag = `${String(journal.entries.length).padStart(4, "0")}_${name}`;
    journal.entries.push({ idx: journal.entries.length, tag });
    writeFileSync(path, JSON.stringify(journal));
    writeFileSync(
      join(dir, `packages/db/drizzle/${tag}.sql`),
      "-- Custom SQL migration file, put your code below! --",
    );
  }

  async function exec(_cmd: string, args: readonly string[]) {
    calls.push({ args });
    if (args.some((arg) => arg.startsWith("create-next-app"))) {
      mkdirSync(join(dir, "apps/client/src/app"), { recursive: true });
      writeFileSync(
        join(dir, "apps/client/package.json"),
        '{ "name": "client" }\n',
      );
      writeFileSync(
        join(dir, "apps/client/next.config.ts"),
        "export default {};\n",
      );
      writeFileSync(
        join(dir, "apps/client/src/app/globals.css"),
        '@import "tailwindcss";\n',
      );
      writeFileSync(join(dir, "apps/client/src/app/layout.tsx"), LAYOUT);
    }
    if (isAuthGenerate(args)) {
      writeFileSync(
        join(dir, SCHEMA_OUTPUT),
        "export const regenerated = 1;\n",
      );
    }
    if (args[1] === "db:generate") generated(args);
    return OK;
  }

  function tree(): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (at: string) => {
      for (const name of readdirSync(at)) {
        const full = join(at, name);
        if (statSync(full).isDirectory()) walk(full);
        else out[relative(dir, full)] = readFileSync(full, "utf8");
      }
    };
    walk(dir);
    return out;
  }

  return {
    dir,
    calls,
    async init(extra = []) {
      const ctx = await createCtx({
        cwd: dir,
        scope: "@demo",
        appName: "demo",
        preset: "full",
        log: createLogger({ quiet: true }),
      });
      ctx.exec = exec;
      const modules: Module[] = modulesByIds([
        ...PRESETS.full.modules,
        ...extra,
      ]);
      await run(ctx, modules);
    },
    migrate(tables) {
      mkdirSync(join(dir, META), { recursive: true });
      writeFileSync(
        join(dir, META, "_journal.json"),
        JSON.stringify({ entries: [{ idx: 0, tag: "0000_core" }] }),
      );
      const snapshot = Object.fromEntries(
        Object.entries(tables).map(([table, columns]) => [
          `public.${table}`,
          {
            name: table,
            columns: Object.fromEntries(columns.map((c) => [c, {}])),
          },
        ]),
      );
      writeFileSync(
        join(dir, META, "0000_snapshot.json"),
        JSON.stringify({ tables: snapshot }),
      );
    },
    upgrade(answers, apply) {
      return upgradeCommand({
        moduleIds: ["auth"],
        apply,
        adopt: [],
        keep: [],
        take: [],
        answers,
        assumeDefaults: false,
        cwd: dir,
        modules: listBuiltInModules(),
        format: async () => {},
        formatWritten: async () => {},
        exec,
      }).then(outcomeExit);
    },
    add(moduleId, answers) {
      return addCommand({
        moduleId,
        yes: true,
        force: true,
        cwd: dir,
        answers,
        modules: listBuiltInModules(),
        exec,
      }).then(outcomeExit);
    },
    tree,
    async recorded(keys) {
      const answers = (await readManifest(dir))?.modules.auth?.answers ?? {};
      return keys.map((key) => answers[key]);
    },
    read: (path) => readFileSync(join(dir, path), "utf8"),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
