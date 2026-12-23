import { describe, expect, mock, test } from "bun:test";
import {
  createServiceBindingReverseProxy,
  type ServiceBindingFetcher,
} from "../../src/adapters/service-binding";

function fakeBinding(): ServiceBindingFetcher & {
  fetch: ReturnType<typeof mock>;
} {
  return {
    fetch: mock(async () => new Response("ok")),
  };
}

describe("createServiceBindingReverseProxy", () => {
  test("calls the binding's fetch with a URL string and a plain RequestInit, never the original Request", async () => {
    const binding = fakeBinding();
    const proxy = createServiceBindingReverseProxy(binding);

    await proxy.forward(new Request("https://inbound.example/path?x=1"));

    expect(binding.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = binding.fetch.mock.calls[0] ?? [];
    expect(typeof url).toBe("string");
    expect(url).toBe("https://inbound.example/path?x=1");
    expect(init).not.toBeInstanceOf(Request);
    expect((init as RequestInit).method).toBe("GET");
  });

  test("preserves the inbound URL by default - a service binding routes by binding, not by hostname", async () => {
    const binding = fakeBinding();
    const proxy = createServiceBindingReverseProxy(binding);

    await proxy.forward(new Request("https://inbound.example/path"));

    const [url] = binding.fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://inbound.example/path");
  });

  test("resolveUrl overrides the forwarded URL", async () => {
    const binding = fakeBinding();
    const proxy = createServiceBindingReverseProxy(binding, {
      resolveUrl: () => "https://inbound.example/rewritten",
    });

    await proxy.forward(new Request("https://inbound.example/path"));

    const [url] = binding.fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://inbound.example/rewritten");
  });

  test("returns the binding's response as-is", async () => {
    const binding = fakeBinding();
    binding.fetch = mock(async () => new Response("body", { status: 201 }));
    const proxy = createServiceBindingReverseProxy(binding);

    const response = await proxy.forward(
      new Request("https://inbound.example/path"),
    );

    expect(response.status).toBe(201);
  });

  test("strips hop-by-hop headers from the binding's response before returning it", async () => {
    const binding = fakeBinding();
    binding.fetch = mock(
      async () =>
        new Response("ok", {
          headers: { connection: "keep-alive", "keep-alive": "timeout=5" },
        }),
    );
    const proxy = createServiceBindingReverseProxy(binding);

    const response = await proxy.forward(
      new Request("https://inbound.example/path"),
    );

    expect(response.headers.get("connection")).toBeNull();
    expect(response.headers.get("keep-alive")).toBeNull();
  });
});
