import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createNodeHttpReverseProxy } from "../../src/adapters/node-http";

const NAVIGATION = {
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "same-origin",
  "sec-fetch-dest": "document",
} as const;

// The backend starts answering at once and finishes after the timeout.
const SLOW_BODY_MS = 400;
const FIRST_RESPONSE_TIMEOUT_MS = 150;

let server: Server;
let origin: string;

function readBody(message: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let text = "";
    message.on("data", (chunk) => {
      text += chunk;
    });
    message.on("end", () => resolve(text));
  });
}

beforeAll(async () => {
  server = createServer(async (message, response) => {
    const body = await readBody(message);
    if (message.url === "/redirect") {
      response.writeHead(302, {
        location: "/next",
        "set-cookie": ["a=1; Path=/", "b=2; Path=/"],
      });
      response.end();
      return;
    }
    if (message.url === "/empty") {
      response.writeHead(204);
      response.end();
      return;
    }
    if (message.url === "/hang") return;
    if (message.url === "/slow-body") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.write("a");
      setTimeout(() => response.end("b"), SLOW_BODY_MS);
      return;
    }
    if (message.url === "/drop") {
      message.socket.destroy();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        method: message.method,
        headers: message.headers,
        body,
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

interface Echo {
  method: string;
  headers: Record<string, string>;
  body: string;
}

async function echoed(response: Response): Promise<Echo> {
  return response.json();
}

describe("createNodeHttpReverseProxy", () => {
  test("forwards the browser's fetch metadata unchanged", async () => {
    const proxy = createNodeHttpReverseProxy(origin);
    const response = await proxy.forward(
      new Request("https://web.example/api/auth/x?y=1", {
        headers: NAVIGATION,
      }),
    );
    const echo = await echoed(response);
    expect({
      mode: echo.headers["sec-fetch-mode"],
      site: echo.headers["sec-fetch-site"],
      dest: echo.headers["sec-fetch-dest"],
      host: echo.headers.host,
    }).toEqual({
      mode: "navigate",
      site: "same-origin",
      dest: "document",
      host: new URL(origin).host,
    });
  });

  test("returns a redirect unfollowed, with every Set-Cookie", async () => {
    const proxy = createNodeHttpReverseProxy(origin);
    const response = await proxy.forward(
      new Request("https://web.example/redirect"),
    );
    expect({
      status: response.status,
      location: response.headers.get("location"),
      cookies: response.headers.getSetCookie(),
    }).toEqual({
      status: 302,
      location: "/next",
      cookies: ["a=1; Path=/", "b=2; Path=/"],
    });
  });

  test("streams a request body through", async () => {
    const proxy = createNodeHttpReverseProxy(origin);
    const response = await proxy.forward(
      new Request("https://web.example/form", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "token=abc",
      }),
    );
    const echo = await echoed(response);
    expect({ method: echo.method, body: echo.body }).toEqual({
      method: "POST",
      body: "token=abc",
    });
  });

  test("a null-body status comes back with no body", async () => {
    const proxy = createNodeHttpReverseProxy(origin);
    const response = await proxy.forward(
      new Request("https://web.example/empty"),
    );
    expect({ status: response.status, body: response.body }).toEqual({
      status: 204,
      body: null,
    });
  });

  test("gives up on a backend that never answers after timeoutMs", async () => {
    const proxy = createNodeHttpReverseProxy(origin, { timeoutMs: 50 });
    const started = Date.now();
    await expect(
      proxy.forward(new Request("https://web.example/hang")),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  test("timeoutMs bounds the wait for a response, not a body still streaming", async () => {
    const proxy = createNodeHttpReverseProxy(origin, {
      timeoutMs: FIRST_RESPONSE_TIMEOUT_MS,
    });
    const response = await proxy.forward(
      new Request("https://web.example/slow-body"),
    );
    expect(await response.text()).toBe("ab");
  });

  test("rejects when the backend closes the connection before answering", async () => {
    const proxy = createNodeHttpReverseProxy(origin);
    await expect(
      proxy.forward(new Request("https://web.example/drop")),
    ).rejects.toThrow();
  });

  test("refuses redirectMode follow", () => {
    expect(() =>
      createNodeHttpReverseProxy(origin, { redirectMode: "follow" }),
    ).toThrow("never follows redirects");
  });
});

// Under Bun, fetch already keeps the header; the defect only shows on Node.
describe("under Node", () => {
  const DIST = join(import.meta.dir, "../../dist");

  async function runOnNode(adapter: string, file: string): Promise<string> {
    const script = `
      import { ${adapter} } from ${JSON.stringify(join(DIST, file))};
      const proxy = ${adapter}(${JSON.stringify(origin)});
      const response = await proxy.forward(new Request("https://web.example/x", { headers: { "sec-fetch-mode": "navigate" } }));
      const echo = await response.json();
      process.stdout.write(echo.headers["sec-fetch-mode"]);
    `;
    // Async: the echo server runs in this process and must keep answering.
    const child = Bun.spawn(["node", "--input-type=module", "-e", script], {
      stderr: "pipe",
    });
    const [out, err] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return out || err;
  }

  test("the node adapter keeps sec-fetch-mode navigate where fetch rewrites it to cors", async () => {
    expect({
      node: await runOnNode("createNodeHttpReverseProxy", "node.js"),
      fetch: await runOnNode("createFetchReverseProxy", "index.js"),
    }).toEqual({ node: "navigate", fetch: "cors" });
  });
});
