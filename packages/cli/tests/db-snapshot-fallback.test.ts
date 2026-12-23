import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, createLogger } from "@anbase/scaffold";
import { journalTags, snapshotTables } from "../src/modules/db/migrations";

const META = "packages/db/drizzle/meta";
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-snapshot-"));
  mkdirSync(join(dir, META), { recursive: true });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("a newest migration without a snapshot falls back to the one before it, as drizzle-kit does", async () => {
  writeFileSync(
    join(dir, META, "_journal.json"),
    JSON.stringify({
      entries: [{ tag: "0000_core" }, { tag: "0001_hand_written" }],
    }),
  );
  writeFileSync(
    join(dir, META, "0000_snapshot.json"),
    JSON.stringify({ tables: { "public.user": { columns: {} } } }),
  );
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    log: createLogger({ quiet: true }),
  });
  const tables = await snapshotTables(ctx, await journalTags(ctx));
  expect(Object.keys(tables)).toEqual(["public.user"]);
});
