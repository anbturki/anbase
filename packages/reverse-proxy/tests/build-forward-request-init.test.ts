import { describe, expect, test } from "bun:test";
import {
  buildForwardRequestInit,
  resolveForwardUrl,
} from "../src/build-forward-request-init";

describe("buildForwardRequestInit", () => {
  test("omits body and duplex for GET", () => {
    const request = new Request("https://origin.example/path");
    const init = buildForwardRequestInit(request);

    expect(init.body).toBeUndefined();
    expect(init.duplex).toBeUndefined();
  });

  test("omits body and duplex for HEAD", () => {
    const request = new Request("https://origin.example/path", {
      method: "HEAD",
    });
    const init = buildForwardRequestInit(request);

    expect(init.body).toBeUndefined();
    expect(init.duplex).toBeUndefined();
  });

  test("sets duplex: half when forwarding a streaming body", () => {
    const request = new Request("https://origin.example/path", {
      method: "POST",
      body: "payload",
    });
    const init = buildForwardRequestInit(request);

    expect(init.body).toBeDefined();
    expect(init.duplex).toBe("half");
  });

  test("defaults redirect to manual", () => {
    const request = new Request("https://origin.example/path");
    const init = buildForwardRequestInit(request);

    expect(init.redirect).toBe("manual");
  });

  test("honors an explicit redirectMode", () => {
    const request = new Request("https://origin.example/path");
    const init = buildForwardRequestInit(request, { redirectMode: "follow" });

    expect(init.redirect).toBe("follow");
  });

  test("threads the request's AbortSignal", () => {
    const request = new Request("https://origin.example/path");
    const init = buildForwardRequestInit(request);

    expect(init.signal).toBe(request.signal);
  });

  test("drops Host so the backend does not see the original inbound hostname", () => {
    const request = new Request("https://origin.example/path", {
      headers: { host: "origin.example" },
    });
    const init = buildForwardRequestInit(request);

    expect((init.headers as Headers).has("host")).toBe(false);
  });

  test("strips hop-by-hop headers via the shared list", () => {
    const request = new Request("https://origin.example/path", {
      headers: { "keep-alive": "timeout=5", "x-keep": "kept" },
    });
    const init = buildForwardRequestInit(request);

    expect((init.headers as Headers).has("keep-alive")).toBe(false);
    expect((init.headers as Headers).get("x-keep")).toBe("kept");
  });
});

describe("resolveForwardUrl", () => {
  test("rewrites the path and query onto a target origin", () => {
    const request = new Request("https://inbound.example/api/users?page=2");
    const url = resolveForwardUrl(request, "https://backend.example");

    expect(url).toBe("https://backend.example/api/users?page=2");
  });

  test("uses only the target's origin - any path component of the target itself is ignored", () => {
    const request = new Request("https://inbound.example/users");
    const url = resolveForwardUrl(request, "https://backend.example/api/users");

    expect(url).toBe("https://backend.example/users");
  });

  test("returns the original URL when no target origin is given", () => {
    const request = new Request("https://inbound.example/path");
    const url = resolveForwardUrl(request);

    expect(url).toBe("https://inbound.example/path");
  });

  test("resolveUrl overrides both the target and the default behavior", () => {
    const request = new Request("https://inbound.example/path");
    const url = resolveForwardUrl(
      request,
      "https://backend.example",
      () => "https://backend.example/rewritten",
    );

    expect(url).toBe("https://backend.example/rewritten");
  });
});
