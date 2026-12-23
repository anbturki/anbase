import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { dirname, join } from "node:path";

// Run by auth-mcp-oauth-cimd-runtime.test.ts in a child `bun test`, outside
// the repo's happy-dom preload (its AbortSignal is not one Bun's Request
// takes), with NODE_EXTRA_CA_CERTS trusting the fixture certificates.
//
// Every DNS answer the generated code gets comes from `answers`, so nothing
// here reaches the network. A name the map does not hold resolves to nothing.
const answers = new Map<string, { address: string; family: number }[]>();
const asked: string[] = [];

mock.module("node:dns/promises", () => ({
  lookup: async (hostname: string) => {
    asked.push(hostname);
    return answers.get(hostname) ?? [];
  },
}));

// The fixture servers listen on loopback, which the transport refuses; only
// the HTTPS describe block below lets that one address through, and every
// other address keeps better-auth's own classification.
const FIXTURE_ADDRESS = "127.0.0.1";
const CIMD_NODE = Bun.resolveSync("@better-auth/cimd/node", import.meta.dir);
const HOST_MODULE = Bun.resolveSync(
  "@better-auth/core/utils/host",
  dirname(CIMD_NODE),
);
const host = await import(HOST_MODULE);
const realHost = { ...host };
const isRealPublic: (value: string) => boolean = host.isPublicRoutableHost;
let fixtureAllowed = false;

mock.module(HOST_MODULE, () => ({
  ...realHost,
  isPublicRoutableHost: (value: string) =>
    (fixtureAllowed && value === FIXTURE_ADDRESS) || isRealPublic(value),
}));

const { fetchClientMetadataResource } = await import("@better-auth/cimd/node");
const { authorizePath, CALLBACK, json, pkce } = await import(
  "../../auth-mcp-flow"
);
const { createMcpRuntime, WEB } = await import("../../auth-mcp-harness");

type Runtime = Awaited<ReturnType<typeof createMcpRuntime>>;

const METADATA_PATH = "/.well-known/oauth-authorization-server/auth";
const NOT_PUBLIC =
  "metadata hostname must resolve only to public-routable addresses";
const FETCH_FAILED =
  "Failed to fetch metadata document (network error or redirect blocked)";

const NON_PUBLIC = [
  { name: "loopback", address: "127.0.0.1", family: 4 },
  { name: "rfc1918-10", address: "10.0.0.1", family: 4 },
  { name: "rfc1918-172", address: "172.16.5.4", family: 4 },
  { name: "rfc1918-192", address: "192.168.1.1", family: 4 },
  { name: "cloud-metadata", address: "169.254.169.254", family: 4 },
  { name: "this-network", address: "0.0.0.1", family: 4 },
  { name: "ipv6-loopback", address: "::1", family: 6 },
  { name: "ipv6-unique-local", address: "fd12:3456::1", family: 6 },
  { name: "ipv6-link-local", address: "fe80::1", family: 6 },
  { name: "ipv4-mapped-private", address: "::ffff:10.0.0.1", family: 6 },
] as const;

const PUBLIC = { address: "93.184.215.14", family: 4 } as const;

let runtime: Runtime;

beforeAll(async () => {
  runtime = await createMcpRuntime({ mcpClientMetadataDocuments: true });
});

afterAll(() => runtime.cleanup());

async function authorize(clientId: string): Promise<Response> {
  const { challenge } = await pkce();
  return runtime.web(authorizePath({ clientId, challenge }));
}

async function refusal(response: Response) {
  return { status: response.status, body: await json(response) };
}

describe("discovery", () => {
  test("the published metadata tells MCP clients URL client ids work", async () => {
    const body = await json(await runtime.web(METADATA_PATH));
    expect(body.client_id_metadata_document_supported).toBe(true);
  });
});

describe("the node transport refuses a host that resolves to a non-public address", () => {
  for (const { name, address, family } of NON_PUBLIC) {
    test(name, async () => {
      answers.set(`${name}.example`, [{ address, family }]);
      await expect(
        fetchClientMetadataResource(`https://${name}.example/mcp.json`, {}),
      ).rejects.toThrow(NOT_PUBLIC);
    });
  }

  test("one non-public answer among public ones refuses the host", async () => {
    answers.set("mixed.example", [PUBLIC, { address: "10.0.0.1", family: 4 }]);
    await expect(
      fetchClientMetadataResource("https://mixed.example/mcp.json", {}),
    ).rejects.toThrow(NOT_PUBLIC);
  });

  test("a host with no answer is refused", async () => {
    await expect(
      fetchClientMetadataResource("https://none.example/mcp.json", {}),
    ).rejects.toThrow("returned no DNS addresses");
  });
});

describe("authorize with a URL client id", () => {
  test("resolves it through the generated transport, which refuses a private address", async () => {
    answers.set("rebind.example", [{ address: "10.1.2.3", family: 4 }]);
    asked.length = 0;
    expect(
      await refusal(await authorize("https://rebind.example/mcp.json")),
    ).toEqual({
      status: 400,
      body: { error: "invalid_client", error_description: FETCH_FAILED },
    });
    expect(asked).toEqual(["rebind.example"]);
  });

  test("a loopback client id is refused before any lookup", async () => {
    asked.length = 0;
    const response = await authorize("https://localhost/mcp.json");
    expect((await refusal(response)).body.error).toBe("invalid_client");
    expect(asked).toEqual([]);
  });
});

function certificate(name: string) {
  const dir = process.env.ANBASE_TEST_CIMD_CERTS;
  if (dir === undefined) throw new Error("ANBASE_TEST_CIMD_CERTS is not set");
  return {
    cert: Bun.file(join(dir, `${name}.pem`)),
    key: Bun.file(join(dir, `${name}.key`)),
  };
}

function serveDocuments(tls: ReturnType<typeof certificate>) {
  const hits: string[] = [];
  const server = Bun.serve({
    hostname: FIXTURE_ADDRESS,
    port: 0,
    tls,
    fetch(request) {
      const url = new URL(request.url);
      hits.push(url.pathname);
      if (url.pathname === "/moved.json") {
        return new Response(null, {
          status: 302,
          headers: { location: "/mcp.json" },
        });
      }
      return Response.json({
        client_id: `https://${url.host}/mcp.json`,
        client_name: "Fixture client",
        redirect_uris: [CALLBACK],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      });
    },
  });
  return { server, hits };
}

describe("over HTTPS to the checked address", () => {
  beforeAll(() => {
    fixtureAllowed = true;
    answers.set("client.test", [{ address: FIXTURE_ADDRESS, family: 4 }]);
  });

  afterAll(() => {
    fixtureAllowed = false;
  });

  test("a document served for the host registers the client and the flow goes on to sign-in", async () => {
    const { server, hits } = serveDocuments(certificate("client.test"));
    try {
      const clientId = `https://client.test:${server.port}/mcp.json`;
      asked.length = 0;
      const response = await authorize(clientId);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toStartWith(
        `${WEB}/auth/oauth/continue?`,
      );
      expect(hits).toEqual(["/mcp.json"]);
      expect(asked).toEqual(["client.test"]);
      const clients = runtime.tables.oauthClient ?? [];
      expect(clients.map((client) => client.clientId)).toContain(clientId);
    } finally {
      server.stop(true);
    }
  });

  test("a redirect is refused, not followed", async () => {
    const { server, hits } = serveDocuments(certificate("client.test"));
    try {
      const response = await authorize(
        `https://client.test:${server.port}/moved.json`,
      );
      expect(await refusal(response)).toEqual({
        status: 400,
        body: {
          error: "invalid_client",
          error_description: "Metadata document fetch returned HTTP 302",
        },
      });
      expect(hits).toEqual(["/moved.json"]);
    } finally {
      server.stop(true);
    }
  });

  test("a certificate for another host is refused: TLS checks the client id's host, not the pinned address", async () => {
    const { server, hits } = serveDocuments(certificate("other.test"));
    try {
      const response = await authorize(
        `https://client.test:${server.port}/mcp.json`,
      );
      expect(await refusal(response)).toEqual({
        status: 400,
        body: { error: "invalid_client", error_description: FETCH_FAILED },
      });
      expect(hits).toEqual([]);
    } finally {
      server.stop(true);
    }
  });
});
