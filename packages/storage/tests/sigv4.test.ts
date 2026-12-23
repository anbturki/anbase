import { describe, expect, test } from "bun:test";
import { encodeKeyPath, presignUrl, signedHeaders } from "../src/sigv4";

// The worked example in AWS's "Authenticating Requests: Using Query
// Parameters (AWS Signature Version 4)" (Amazon S3 API reference).
const AWS_EXAMPLE = {
  credentials: {
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    region: "us-east-1",
  },
  target: {
    method: "GET",
    origin: "https://examplebucket.s3.amazonaws.com",
    path: "/test.txt",
    query: [],
    headers: {},
    now: new Date("2013-05-24T00:00:00Z"),
  },
  signature: "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
} as const;

describe("presignUrl", () => {
  test("reproduces AWS's published presigned GET example", async () => {
    const url = new URL(
      await presignUrl(AWS_EXAMPLE.credentials, AWS_EXAMPLE.target, 86_400),
    );
    expect(url.origin).toBe("https://examplebucket.s3.amazonaws.com");
    expect(url.pathname).toBe("/test.txt");
    expect(url.searchParams.get("X-Amz-Credential")).toBe(
      "AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request",
    );
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
    expect(url.searchParams.get("X-Amz-Signature")).toBe(AWS_EXAMPLE.signature);
  });

  test("signs a session token into the query", async () => {
    const url = new URL(
      await presignUrl(
        { ...AWS_EXAMPLE.credentials, sessionToken: "token/+=" },
        AWS_EXAMPLE.target,
        86_400,
      ),
    );
    expect(url.searchParams.get("X-Amz-Security-Token")).toBe("token/+=");
    expect(url.searchParams.get("X-Amz-Signature")).not.toBe(
      AWS_EXAMPLE.signature,
    );
  });

  test("lists a signed header in X-Amz-SignedHeaders, sorted", async () => {
    const url = new URL(
      await presignUrl(
        AWS_EXAMPLE.credentials,
        { ...AWS_EXAMPLE.target, headers: { "content-type": "video/mp4" } },
        60,
      ),
    );
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-type;host",
    );
  });
});

describe("signedHeaders", () => {
  // AWS's "Signature Calculations for the Authorization Header: Transferring
  // Payload in a Single Chunk", example GET Object.
  test("reproduces AWS's published GET Object header example", async () => {
    const headers = await signedHeaders(
      AWS_EXAMPLE.credentials,
      { ...AWS_EXAMPLE.target, headers: { range: "bytes=0-9" } },
      "",
    );
    expect(headers.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  test("hashes the payload and names every signed header", async () => {
    const headers = await signedHeaders(
      AWS_EXAMPLE.credentials,
      { ...AWS_EXAMPLE.target, method: "POST", query: [["uploads", ""]] },
      "",
    );
    expect(headers["x-amz-content-sha256"]).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(headers["x-amz-date"]).toBe("20130524T000000Z");
    expect(headers.authorization).toStartWith(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=",
    );
  });
});

describe("canonical header values", () => {
  // SigV4 trims and collapses spaces only; U+00A0 is part of the value.
  test("collapse spaces and tabs, and keep a no-break space", async () => {
    const sign = (value: string) =>
      signedHeaders(
        AWS_EXAMPLE.credentials,
        { ...AWS_EXAMPLE.target, headers: { "x-amz-meta-a": value } },
        "",
      );
    const spaced = await sign("  a \t  b  ");
    const plain = await sign("a b");
    expect(spaced.authorization).toBe(plain.authorization);
    const nbsp = await sign("a b\u00a0");
    expect(nbsp.authorization).not.toBe(plain.authorization);
  });
});

describe("encodeKeyPath", () => {
  test("encodes each segment once and keeps the slashes", () => {
    expect(encodeKeyPath("a b/c+d/é(1).txt")).toBe(
      "a%20b/c%2Bd/%C3%A9%281%29.txt",
    );
  });
});
