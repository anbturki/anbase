import { describe, expect, test } from "bun:test";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import { createFetchReverseProxy } from "../src/adapters/fetch";
import { extendReverseProxyPort } from "../src/extend-reverse-proxy-port";
import type { ReverseProxyExtensions } from "../src/extension-points";

function extensionsFrom(
  parts: ContractParts<Request, Response>,
): ReverseProxyExtensions {
  const plugin = parts.plugin;
  const plugins = plugin
    ? [
        {
          id: plugin.id,
          hooks: { beforeForward: plugin.before },
          overrides: { forward: plugin.override },
        },
      ]
    : [];
  return {
    hooks: {
      beforeForward: parts.before,
      afterForward: parts.after,
      onError: parts.onError,
    },
    overrides: { forward: parts.override },
    plugins,
  };
}

const subject: ContractSubject<Request, Response> = {
  op: "forward",
  points: {
    before: "beforeForward",
    after: "afterForward",
    override: "forward",
  },
  input: new Request("https://web.example.com/api/items"),
  replacement: new Request("https://web.example.com/api/other"),
  result: new Response("ok"),
  extend: (operation, parts) =>
    extendReverseProxyPort(
      { kind: "fetch", forward: operation },
      extensionsFrom(parts),
    ).forward,
};

describe("@anbase/reverse-proxy extension contract (beforeForward, afterForward, onError, forward)", () => {
  for (const contractCase of extensionContractCases(subject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("a beforeForward hook cannot bypass the adapter's header stripping", () => {
  test("a hop-by-hop header a hook adds never reaches the backend", async () => {
    const sent: Headers[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = Object.assign(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        sent.push(new Headers(init?.headers));
        return new Response("ok");
      },
      { preconnect: original.preconnect },
    );
    try {
      const proxy = extendReverseProxyPort(
        createFetchReverseProxy("https://api.example.com"),
        {
          hooks: {
            beforeForward: (request) => {
              const headers = new Headers(request.headers);
              headers.set("connection", "keep-alive");
              headers.set("x-added", "yes");
              return new Request(request, { headers });
            },
          },
        },
      );
      await proxy.forward(new Request("https://web.example.com/a"));
    } finally {
      globalThis.fetch = original;
    }
    expect(sent[0]?.get("x-added")).toBe("yes");
    expect(sent[0]?.has("connection")).toBe(false);
  });

  test("with no extensions the port is returned as it is", () => {
    const port = {
      kind: "fetch" as const,
      forward: async () => new Response("ok"),
    };
    expect(extendReverseProxyPort(port, {})).toBe(port);
  });
});
