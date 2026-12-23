import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@anbase/logger";
import { createDocsSource } from "../src/docs-source";
import { MINISEARCH_INDEX } from "../src/search-index";
import { layerProviders } from "../src/sources";
import { createCheckoutProvider } from "../src/sources/adapters/checkout";

const silentLogger = () => createLogger({ name: "test", level: "silent" });

function checkoutSource(contentDir: string) {
  const provider = createCheckoutProvider({
    contentDir,
    packagesDir: join(contentDir, "no-packages"),
  });
  return createDocsSource(
    layerProviders([provider]),
    { searchIndex: { kind: MINISEARCH_INDEX } },
    silentLogger(),
  );
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-docs-source-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function page(title: string, body: string): string {
  // Quoted: a bare scalar starting with @ is a reserved indicator in YAML, so
  // the frontmatter would silently parse as empty.
  return `---
title: "${title}"
description: a package
kind: package
---

## Overview

${body}
`;
}

async function write(name: string, content: string): Promise<void> {
  await Bun.write(join(dir, "area", name), content);
}

describe("createDocsSource", () => {
  test("serves an edit made after the first read", async () => {
    await write("elysia.mdx", page("@anbase/elysia", "no guard here"));
    const source = checkoutSource(dir);

    const before = await source.current();
    expect(before.pagesById.get("elysia")?.content).toContain("no guard here");

    await write("elysia.mdx", page("@anbase/elysia", "rateLimitGuard(port)"));
    const after = await source.current();

    expect(after.pagesById.get("elysia")?.content).toContain(
      "rateLimitGuard(port)",
    );
    expect(
      after.search.search("rateLimitGuard", { limit: 10 }),
    ).not.toBeEmpty();
  });

  test("reuses the built snapshot while nothing on disk moves", async () => {
    await write("elysia.mdx", page("@anbase/elysia", "body"));
    const source = checkoutSource(dir);

    const first = await source.current();
    const second = await source.current();

    expect(second).toBe(first);
  });

  test("detects a same-size edit, which only the mtime half can catch", async () => {
    await write("elysia.mdx", page("@anbase/elysia", "aaaa"));
    const source = checkoutSource(dir);
    expect((await source.current()).pagesById.get("elysia")?.content).toContain(
      "aaaa",
    );

    // Same byte length, so the size half of the fingerprint cannot see it, and
    // the mtime is set explicitly rather than left to the clock - two writes
    // can land in the same millisecond, which is exactly how a reload test
    // ends up passing on timing luck instead of by construction.
    await write("elysia.mdx", page("@anbase/elysia", "bbbb"));
    const future = new Date(Date.now() + 10_000);
    utimesSync(join(dir, "area", "elysia.mdx"), future, future);

    expect((await source.current()).pagesById.get("elysia")?.content).toContain(
      "bbbb",
    );
  });

  test("detects a same-mtime edit, which only the size half can catch", async () => {
    await write("elysia.mdx", page("@anbase/elysia", "short"));
    const source = checkoutSource(dir);
    const stamp = new Date(Date.now() - 5_000);
    utimesSync(join(dir, "area", "elysia.mdx"), stamp, stamp);
    expect((await source.current()).pagesById.get("elysia")?.content).toContain(
      "short",
    );

    await write(
      "elysia.mdx",
      page("@anbase/elysia", "a considerably longer body"),
    );
    utimesSync(join(dir, "area", "elysia.mdx"), stamp, stamp);

    expect((await source.current()).pagesById.get("elysia")?.content).toContain(
      "a considerably longer body",
    );
  });

  test("picks up an added page and drops a deleted one", async () => {
    await write("elysia.mdx", page("@anbase/elysia", "body"));
    const source = checkoutSource(dir);
    await source.current();

    await write("cache.mdx", page("@anbase/cache", "body"));
    const added = await source.current();
    expect([...added.pagesById.keys()].sort()).toEqual(["cache", "elysia"]);

    rmSync(join(dir, "area", "cache.mdx"));
    const removed = await source.current();
    expect([...removed.pagesById.keys()]).toEqual(["elysia"]);
  });
});

describe("createDocsSource resilience", () => {
  const brokenPage = `---
title: "@anbase/broken"
description: a package
kind: nonsense
---

## Overview

body
`;

  test("keeps serving the last good snapshot when a reload fails", async () => {
    await write("elysia.mdx", page("@anbase/elysia", "the good body"));
    const source = checkoutSource(dir);
    const good = await source.current();

    // Before reloading existed, a bad content dir could not break a running
    // server - it just kept its boot snapshot. Reloading must not trade that
    // away: one unparseable page would otherwise fail every tool call.
    await write("broken.mdx", brokenPage);
    const afterFailure = await source.current();

    expect(afterFailure).toBe(good);
    expect(afterFailure.pagesById.get("elysia")?.content).toContain(
      "the good body",
    );
  });

  test("recovers once the bad page is fixed", async () => {
    await write("elysia.mdx", page("@anbase/elysia", "body"));
    const source = checkoutSource(dir);
    await source.current();

    await write("broken.mdx", brokenPage);
    await source.current();

    rmSync(join(dir, "area", "broken.mdx"));
    const recovered = await source.current();
    expect([...recovered.pagesById.keys()]).toEqual(["elysia"]);
  });

  test("throws when the very first build fails, since there is nothing to serve", async () => {
    await write("broken.mdx", brokenPage);
    const source = checkoutSource(dir);

    await expect(source.current()).rejects.toThrow(/kind/);
  });

  test("coalesces concurrent rebuilds into one", async () => {
    await write("elysia.mdx", page("@anbase/elysia", "body"));
    const source = checkoutSource(dir);
    await source.current();

    await write("cache.mdx", page("@anbase/cache", "body"));

    // Two callers arriving together on a changed tree must join one rebuild.
    // Independent rebuilds would each produce their own snapshot object, so
    // reference equality is what distinguishes coalesced from duplicated.
    const [first, second] = await Promise.all([
      source.current(),
      source.current(),
    ]);

    expect(first).toBe(second);
  });
});
