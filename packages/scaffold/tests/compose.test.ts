import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addService,
  hasService,
  patchService,
  removeService,
  unpatchService,
} from "../src/compose";

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-compose-"));
  path = join(dir, "compose.yaml");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("compose", () => {
  test("addService creates the file and adds the service", async () => {
    await addService(path, "postgres", { image: "postgres:17" });
    expect(await hasService(path, "postgres")).toBe(true);
    const text = await Bun.file(path).text();
    expect(text).toContain("postgres:");
    expect(text).toContain("image: postgres:17");
  });

  test("addService is idempotent: re-adding the same service does not duplicate", async () => {
    await addService(path, "redis", { image: "redis:7-alpine" });
    await addService(path, "redis", { image: "redis:8-alpine" });
    const text = await Bun.file(path).text();
    expect(text.match(/redis:/g)?.length).toBe(2); // service key + image value
    expect(text).toContain("redis:7-alpine");
    expect(text).not.toContain("redis:8-alpine");
  });

  test("removeService deletes the service", async () => {
    await addService(path, "postgres", { image: "postgres:17" });
    await addService(path, "redis", { image: "redis:7-alpine" });
    await removeService(path, "postgres");
    expect(await hasService(path, "postgres")).toBe(false);
    expect(await hasService(path, "redis")).toBe(true);
  });

  test("hasService returns false on a missing file", async () => {
    expect(await hasService(path, "anything")).toBe(false);
  });

  test("addService emits block-style YAML, not flow-style", async () => {
    await addService(path, "postgres", {
      image: "postgres:17-alpine",
      ports: ["5432:5432"],
      environment: { POSTGRES_USER: "postgres", POSTGRES_DB: "app" },
      healthcheck: {
        test: ["CMD-SHELL", "pg_isready -U postgres"],
        retries: 5,
      },
    });
    const text = await Bun.file(path).text();
    // Block style means newline-separated keys/items, not `{ k: v, ... }` or
    // `[ a, b ]` on one line. A flow-style regression would put braces or
    // bracketed inline arrays in the output; assert neither appear.
    expect(text).not.toMatch(/\{\s*[^}\n]*:[^}\n]*\}/); // no inline maps
    expect(text).not.toMatch(/:\s*\[[^\]\n]*\]/); // no inline seqs after a key
    // And the structural markers we DO want.
    expect(text).toContain("\n  postgres:\n");
    expect(text).toContain("\n    ports:\n      - 5432:5432\n");
    expect(text).toContain("\n      POSTGRES_USER: postgres\n");
  });
});

describe("patchService", () => {
  const wiring = {
    environment: { DATABASE_URL: "postgres://db" },
    depends_on: { postgres: { condition: "service_healthy" } },
  };

  test("merges into an existing service without dropping its own keys", async () => {
    await addService(path, "backend", {
      image: "app",
      environment: { PORT: "8080" },
    });
    await patchService(path, "backend", wiring);

    const text = await Bun.file(path).text();
    expect(text).toContain('PORT: "8080"');
    expect(text).toContain("DATABASE_URL: postgres://db");
    expect(text).toContain("condition: service_healthy");
  });

  test("two modules patching the same nested map both survive", async () => {
    await addService(path, "backend", { environment: { PORT: "8080" } });
    await patchService(path, "backend", {
      environment: { DATABASE_URL: "postgres://db" },
    });
    await patchService(path, "backend", {
      environment: { REDIS_URL: "redis://cache" },
    });

    const text = await Bun.file(path).text();
    expect(text).toContain('PORT: "8080"');
    expect(text).toContain("DATABASE_URL: postgres://db");
    expect(text).toContain("REDIS_URL: redis://cache");
  });

  test("is a no-op when the service or the file is absent", async () => {
    await patchService(path, "backend", wiring);
    expect(await hasService(path, "backend")).toBe(false);

    await addService(path, "other", { image: "x" });
    await patchService(path, "backend", wiring);
    const text = await Bun.file(path).text();
    expect(text).not.toContain("DATABASE_URL");
  });

  test("unpatchService removes only what the patch introduced", async () => {
    await addService(path, "backend", { environment: { PORT: "8080" } });
    await patchService(path, "backend", wiring);
    await unpatchService(path, "backend", wiring);

    const text = await Bun.file(path).text();
    expect(text).toContain('PORT: "8080"');
    expect(text).not.toContain("DATABASE_URL");
    expect(text).not.toContain("depends_on");
    expect(await hasService(path, "backend")).toBe(true);
  });

  test("unpatchService drops a nested map only once it is empty", async () => {
    await addService(path, "backend", { image: "app" });
    await patchService(path, "backend", {
      environment: { DATABASE_URL: "postgres://db", REDIS_URL: "redis://c" },
    });
    await unpatchService(path, "backend", {
      environment: { DATABASE_URL: "postgres://db" },
    });

    const text = await Bun.file(path).text();
    expect(text).toContain("REDIS_URL: redis://c");
    expect(text).toContain("environment:");

    await unpatchService(path, "backend", {
      environment: { REDIS_URL: "redis://c" },
    });
    expect(await Bun.file(path).text()).not.toContain("environment:");
  });
});
