import { afterEach, describe, expect, mock, test } from "bun:test";
import type { ServiceBindingFetcher } from "../src/adapters/service-binding";
import { serviceBindingFetch } from "../src/service-binding-fetch";

type Call = [string, RequestInit];

function fakeBinding() {
  const calls: Call[] = [];
  const binding: ServiceBindingFetcher = {
    fetch: mock(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input !== "string" || init === undefined) {
        throw new Error("Invalid URL: [object Request]");
      }
      calls.push([input, init]);
      return new Response("ok", { status: 201 });
    }),
  };
  return { binding, calls };
}

const NativeRequest = globalThis.Request;

// workerd rejects cache modes it does not implement, where Bun accepts them.
class WorkerdRequest extends NativeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    if (init?.cache !== undefined) {
      throw new TypeError(`Unsupported cache mode: ${init.cache}`);
    }
    super(input, init);
  }
}

afterEach(() => {
  globalThis.Request = NativeRequest;
});

describe("serviceBindingFetch", () => {
  test("sends a Request input as a URL string plus a plain init", async () => {
    const { binding, calls } = fakeBinding();
    const apiFetch = serviceBindingFetch(binding);

    const response = await apiFetch(
      new Request("https://api.example/api/me?x=1", {
        headers: { cookie: "session=a" },
      }),
    );

    expect(response.status).toBe(201);
    const [url, init] = calls[0] ?? ["", {}];
    expect(url).toBe("https://api.example/api/me?x=1");
    expect(init).not.toBeInstanceOf(Request);
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("cookie")).toBe("session=a");
    expect(init.body).toBeUndefined();
  });

  test("a cache mode or Next's next field never reaches a Request or the binding", async () => {
    globalThis.Request = WorkerdRequest;
    const { binding, calls } = fakeBinding();
    const apiFetch = serviceBindingFetch(binding);
    const init: RequestInit = { cache: "force-cache" };
    Reflect.set(init, "next", { revalidate: 60 });

    await apiFetch("https://api.example/api/me", init);

    const [, forwarded] = calls[0] ?? ["", {}];
    expect(Object.hasOwn(forwarded, "cache")).toBe(false);
    expect(Object.hasOwn(forwarded, "next")).toBe(false);
  });

  test("redirects come back as they are unless the call opts into follow", async () => {
    const { binding, calls } = fakeBinding();
    const apiFetch = serviceBindingFetch(binding);

    await apiFetch("https://api.example/a");
    await apiFetch("https://api.example/b", { redirect: "follow" });

    expect(calls.map(([, init]) => init.redirect)).toEqual([
      "manual",
      "follow",
    ]);
  });

  test("drops Host and hop-by-hop headers, so the bound Worker sees its own host", async () => {
    const { binding, calls } = fakeBinding();
    const apiFetch = serviceBindingFetch(binding);

    await apiFetch("https://api.example/api/me", {
      headers: {
        host: "web.example",
        connection: "keep-alive",
        cookie: "session=a",
      },
    });

    const headers = new Headers(calls[0]?.[1].headers);
    expect(headers.get("host")).toBeNull();
    expect(headers.get("connection")).toBeNull();
    expect(headers.get("cookie")).toBe("session=a");
  });

  test("streams a body with duplex half", async () => {
    const { binding, calls } = fakeBinding();
    const apiFetch = serviceBindingFetch(binding);

    await apiFetch(new URL("https://api.example/api/items"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "a" }),
    });

    const [url, init] = calls[0] ?? ["", {}];
    expect(url).toBe("https://api.example/api/items");
    expect(init.method).toBe("POST");
    expect(Reflect.get(init, "duplex")).toBe("half");
    expect(await new Response(init.body).text()).toBe('{"name":"a"}');
  });
});
