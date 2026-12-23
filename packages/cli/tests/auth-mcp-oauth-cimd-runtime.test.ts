import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The client metadata document flow runs in a child `bun test`: the repo's
// happy-dom preload swaps AbortController for one Bun's Request refuses, and
// Bun reads NODE_EXTRA_CA_CERTS only at startup.
const CLI = join(import.meta.dir, "..");
const FIXTURE = "./tests/fixtures/cimd/client-metadata.fixture.ts";
const HOSTS = ["client.test", "other.test"] as const;
const FIXTURE_TESTS = 18;
const RUN_TIMEOUT_MS = 120_000;

let certs: string;

function selfSigned(hostname: string): void {
  const result = Bun.spawnSync(
    [
      "openssl",
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      `/CN=${hostname}`,
      "-addext",
      `subjectAltName=DNS:${hostname}`,
      "-keyout",
      join(certs, `${hostname}.key`),
      "-out",
      join(certs, `${hostname}.pem`),
    ],
    { stderr: "pipe" },
  );
  if (result.exitCode !== 0) {
    throw new Error(`openssl failed: ${result.stderr.toString()}`);
  }
}

beforeAll(() => {
  certs = mkdtempSync(join(tmpdir(), "anbase-cimd-certs-"));
  for (const hostname of HOSTS) selfSigned(hostname);
  const bundle = HOSTS.map((hostname) =>
    readFileSync(join(certs, `${hostname}.pem`), "utf8"),
  ).join("");
  writeFileSync(join(certs, "trusted.pem"), bundle);
});

afterAll(() => rmSync(certs, { recursive: true, force: true }));

test(
  "client metadata documents end to end: non-public addresses, redirects, certificates",
  () => {
    const run = Bun.spawnSync([process.execPath, "test", FIXTURE], {
      cwd: CLI,
      env: {
        ...process.env,
        NODE_EXTRA_CA_CERTS: join(certs, "trusted.pem"),
        ANBASE_TEST_CIMD_CERTS: certs,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = `${run.stdout.toString()}${run.stderr.toString()}`;
    expect({ exitCode: run.exitCode, output }).toMatchObject({ exitCode: 0 });
    expect(output).toContain(` ${FIXTURE_TESTS} pass`);
    expect(output).toContain(" 0 fail");
  },
  RUN_TIMEOUT_MS,
);
