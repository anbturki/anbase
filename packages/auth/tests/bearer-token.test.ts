import { describe, expect, test } from "bun:test";
import { bearerToken } from "../src/index";

function headers(value?: string): Headers {
  const result = new Headers();
  if (value !== undefined) result.set("authorization", value);
  return result;
}

describe("bearerToken", () => {
  test("reads the token from a Request or Headers", () => {
    const request = new Request("https://api.example/", {
      headers: { Authorization: "Bearer demo_abc.DEF-1~+/=" },
    });
    expect(bearerToken(request)).toBe("demo_abc.DEF-1~+/=");
    expect(bearerToken(headers("Bearer tok"))).toBe("tok");
  });

  test("the scheme is case-insensitive", () => {
    expect(bearerToken(headers("bearer tok"))).toBe("tok");
    expect(bearerToken(headers("BEARER  tok"))).toBe("tok");
  });

  test("anything else is not a bearer token", () => {
    expect(bearerToken(headers())).toBeNull();
    expect(bearerToken(headers("Basic dXNlcjpwYXNz"))).toBeNull();
    expect(bearerToken(headers("Bearer"))).toBeNull();
    expect(bearerToken(headers("Bearer "))).toBeNull();
    expect(bearerToken(headers("Bearer a b"))).toBeNull();
    expect(bearerToken(headers("Bearer a, Bearer b"))).toBeNull();
    expect(bearerToken(headers("Bearertok"))).toBeNull();
    expect(bearerToken(headers("Bearer tok=x"))).toBeNull();
  });

  test("two Authorization headers are refused", () => {
    const both = new Headers();
    both.append("authorization", "Bearer a");
    both.append("authorization", "Bearer b");
    expect(bearerToken(both)).toBeNull();
  });
});
