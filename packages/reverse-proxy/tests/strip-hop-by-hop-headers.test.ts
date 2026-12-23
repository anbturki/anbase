import { describe, expect, test } from "bun:test";
import {
  stripHopByHopHeaders,
  stripResponseHopByHopHeaders,
} from "../src/strip-hop-by-hop-headers";

describe("stripHopByHopHeaders", () => {
  test("strips RFC 9110 §7.6.1's exact list", () => {
    const headers = new Headers({
      "proxy-connection": "keep-alive",
      "keep-alive": "timeout=5",
      te: "trailers",
      "transfer-encoding": "chunked",
      upgrade: "websocket",
      "content-type": "application/json",
    });

    const stripped = stripHopByHopHeaders(headers);

    expect(stripped.has("proxy-connection")).toBe(false);
    expect(stripped.has("keep-alive")).toBe(false);
    expect(stripped.has("te")).toBe(false);
    expect(stripped.has("transfer-encoding")).toBe(false);
    expect(stripped.has("upgrade")).toBe(false);
    expect(stripped.get("content-type")).toBe("application/json");
  });

  test("strips Proxy-Authenticate and Proxy-Authorization", () => {
    const headers = new Headers({
      "proxy-authenticate": "Basic",
      "proxy-authorization": "Basic abc123",
    });

    const stripped = stripHopByHopHeaders(headers);

    expect(stripped.has("proxy-authenticate")).toBe(false);
    expect(stripped.has("proxy-authorization")).toBe(false);
  });

  test("does not strip Trailer - it is end-to-end metadata, not hop-by-hop", () => {
    const headers = new Headers({ trailer: "Expires" });

    const stripped = stripHopByHopHeaders(headers);

    expect(stripped.get("trailer")).toBe("Expires");
  });

  test("removes header names listed in Connection's own value, then Connection itself", () => {
    const headers = new Headers({
      connection: "X-Custom-Hop",
      "x-custom-hop": "should be removed",
      "x-keep": "kept",
    });

    const stripped = stripHopByHopHeaders(headers);

    expect(stripped.has("connection")).toBe(false);
    expect(stripped.has("x-custom-hop")).toBe(false);
    expect(stripped.get("x-keep")).toBe("kept");
  });

  test("strips additionalStrippedHeaders when given", () => {
    const headers = new Headers({
      "x-internal-token": "secret",
      "x-keep": "kept",
    });

    const stripped = stripHopByHopHeaders(headers, ["x-internal-token"]);

    expect(stripped.has("x-internal-token")).toBe(false);
    expect(stripped.get("x-keep")).toBe("kept");
  });

  test("does not mutate the input headers", () => {
    const headers = new Headers({ "keep-alive": "timeout=5" });

    stripHopByHopHeaders(headers);

    expect(headers.get("keep-alive")).toBe("timeout=5");
  });
});

describe("stripResponseHopByHopHeaders", () => {
  test("strips hop-by-hop headers while preserving status, statusText, and body", async () => {
    const response = new Response("body", {
      status: 201,
      statusText: "Created",
      headers: { connection: "keep-alive", "content-type": "text/plain" },
    });

    const stripped = stripResponseHopByHopHeaders(response);

    expect(stripped.status).toBe(201);
    expect(stripped.statusText).toBe("Created");
    expect(stripped.headers.has("connection")).toBe(false);
    expect(stripped.headers.get("content-type")).toBe("text/plain");
    expect(await stripped.text()).toBe("body");
  });

  test("strips additionalStrippedHeaders when given", () => {
    const response = new Response(null, {
      headers: { "x-internal-token": "secret", "x-keep": "kept" },
    });

    const stripped = stripResponseHopByHopHeaders(response, [
      "x-internal-token",
    ]);

    expect(stripped.headers.has("x-internal-token")).toBe(false);
    expect(stripped.headers.get("x-keep")).toBe("kept");
  });
});
