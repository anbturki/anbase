import { describe, expect, test } from "bun:test";
import {
  type FetchLike,
  S3_ADDRESSING,
  type S3SignedUploadsConfig,
  s3SignedUploads,
} from "../src/adapters/s3-signed-uploads";
import { MULTIPART_LIMITS, SINGLE_PUT_LIMITS } from "../src/direct-upload-port";
import { S3RequestError } from "../src/s3-request-error";

const NOW = new Date("2026-10-05T12:00:00Z");

const CONFIG: S3SignedUploadsConfig = {
  accessKeyId: "access-key",
  secretAccessKey: "secret-key",
  bucket: "uploads",
  endpoint: "https://0123456789abcdef.r2.cloudflarestorage.com",
  now: () => NOW,
};

interface Sent {
  url: string;
  init: RequestInit;
}

function recordingFetch(answer: () => Response): {
  fetch: FetchLike;
  sent: Sent[];
} {
  const sent: Sent[] = [];
  return {
    sent,
    fetch: async (url, init) => {
      sent.push({ url, init });
      return answer();
    },
  };
}

function headersOf(sent: Sent | undefined): Record<string, string> {
  return (sent?.init.headers ?? {}) as Record<string, string>;
}

function amzDate(value: string): Date {
  const iso = value.replace(
    /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
    "$1-$2-$3T$4:$5:$6Z",
  );
  return new Date(iso);
}

function sortedParams(url: URL): [string, string][] {
  return [...url.searchParams].sort(([a], [b]) => a.localeCompare(b));
}

describe("s3SignedUploads presigning", () => {
  // Bun's own S3 client signs the same request: an independent oracle. It
  // reads the real clock, so ours signs at the time Bun's URL carries.
  test("presignGet and presignPut match Bun.S3Client for the same request", async () => {
    const bun = new Bun.S3Client({
      accessKeyId: CONFIG.accessKeyId,
      secretAccessKey: CONFIG.secretAccessKey,
      bucket: CONFIG.bucket,
      endpoint: CONFIG.endpoint,
      region: "auto",
    });
    const key = "videos/a b(1).mp4";
    for (const method of ["GET", "PUT"] as const) {
      const expected = new URL(
        bun.file(key).presign({ method, expiresIn: 600 }),
      );
      const signedAt = amzDate(expected.searchParams.get("X-Amz-Date") ?? "");
      const uploads = s3SignedUploads({ ...CONFIG, now: () => signedAt });
      const url =
        method === "GET"
          ? await uploads.presignGet(key, 600)
          : (await uploads.presignPut(key, 600)).url;
      const actual = new URL(url);
      expect(actual.pathname).toBe(expected.pathname);
      expect(sortedParams(actual)).toEqual(sortedParams(expected));
    }
  });

  test("presignPut signs the Content-Type and returns it as a header to send", async () => {
    const put = await s3SignedUploads(CONFIG).presignPut("a.mp4", 60, {
      contentType: "video/mp4",
    });
    const url = new URL(put.url);
    expect(url.pathname).toBe("/uploads/a.mp4");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-type;host",
    );
    expect(put.headers).toEqual({ "content-type": "video/mp4" });
  });

  test("virtual-host addressing puts the bucket in the host name", async () => {
    const uploads = s3SignedUploads({
      ...CONFIG,
      endpoint: "https://s3.us-east-1.amazonaws.com",
      region: "us-east-1",
      addressing: S3_ADDRESSING.virtualHost,
    });
    const url = new URL(await uploads.presignGet("a.txt", 60));
    expect(url.host).toBe("uploads.s3.us-east-1.amazonaws.com");
    expect(url.pathname).toBe("/a.txt");
    expect(url.searchParams.get("X-Amz-Credential")).toBe(
      "access-key/20261005/us-east-1/s3/aws4_request",
    );
  });

  test("presignUploadPart signs the part number and upload id", async () => {
    const url = new URL(
      await s3SignedUploads(CONFIG).presignUploadPart(
        "big.mp4",
        "up/1+2",
        7,
        3600,
      ),
    );
    expect(url.searchParams.get("partNumber")).toBe("7");
    expect(url.searchParams.get("uploadId")).toBe("up/1+2");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("3600");
  });

  test("refuses an expiry outside 1 second to 7 days, and a part number outside 1-10000", async () => {
    const uploads = s3SignedUploads(CONFIG);
    expect(uploads.presignGet("a", 0)).rejects.toThrow(
      "expiresInSeconds must be a whole number from 1 to 604800, not 0.",
    );
    expect(uploads.presignPut("a", 604_801)).rejects.toThrow("not 604801");
    expect(uploads.presignUploadPart("a", "u", 10_001, 60)).rejects.toThrow(
      "partNumber must be a whole number from 1 to 10000, not 10001.",
    );
    expect(uploads.presignGet("", 60)).rejects.toThrow(
      "an object key cannot be empty.",
    );
  });

  test("refuses an endpoint with a path or credentials", () => {
    expect(() =>
      s3SignedUploads({ ...CONFIG, endpoint: "https://host.example/bucket" }),
    ).toThrow("endpoint must be an http(s) origin");
    expect(() =>
      s3SignedUploads({ ...CONFIG, endpoint: "https://u:p@host.example" }),
    ).toThrow("endpoint must be an http(s) origin");
    expect(() =>
      s3SignedUploads({ ...CONFIG, endpoint: "ftp://host.example" }),
    ).toThrow("endpoint must be an http(s) origin");
  });
});

describe("s3SignedUploads signed size and headers", () => {
  test("presignPut signs Content-Length and extra headers, and returns every one to send", async () => {
    const put = await s3SignedUploads(CONFIG).presignPut("a.mp4", 60, {
      contentType: "video/mp4",
      contentLength: 1024,
      headers: {
        "Content-Disposition": 'attachment; filename="a.mp4"',
        "x-amz-meta-owner": "u1",
      },
    });
    expect(put.headers).toEqual({
      "content-disposition": 'attachment; filename="a.mp4"',
      "x-amz-meta-owner": "u1",
      "content-type": "video/mp4",
      "content-length": "1024",
    });
    expect(new URL(put.url).searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-disposition;content-length;content-type;host;x-amz-meta-owner",
    );
  });

  test("presignUploadPart signs a part's Content-Length", async () => {
    const url = new URL(
      await s3SignedUploads(CONFIG).presignUploadPart("a", "u", 1, 60, {
        contentLength: MULTIPART_LIMITS.minPartBytes,
      }),
    );
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-length;host",
    );
  });

  test("createMultipartUpload sends and signs the object's headers", async () => {
    const recorder = recordingFetch(
      () => new Response("<R><UploadId>id1</UploadId></R>"),
    );
    const uploads = s3SignedUploads({ ...CONFIG, fetch: recorder.fetch });
    await uploads.createMultipartUpload("a", {
      headers: { "cache-control": "max-age=60" },
    });
    const headers = headersOf(recorder.sent[0]);
    expect(headers["cache-control"]).toBe("max-age=60");
    expect(headers.authorization).toContain(
      "SignedHeaders=cache-control;host;",
    );
  });

  test.each([
    [
      { contentLength: -1 },
      "contentLength must be a whole number of bytes from 0 to",
    ],
    [
      { contentLength: SINGLE_PUT_LIMITS.maxBytes + 1 },
      "contentLength must be",
    ],
    [
      { headers: { host: "x" } },
      "cannot sign header host: browsers never send it",
    ],
    [
      { headers: { authorization: "x" } },
      "cannot sign header authorization: the signer sets it.",
    ],
    [
      { headers: { Origin: "x" } },
      "cannot sign header Origin: browsers never send it",
    ],
    [
      { headers: { "sec-ch-ua": "x" } },
      "cannot sign header sec-ch-ua: browsers never send it",
    ],
    [
      { headers: { "proxy-authorization": "x" } },
      "cannot sign header proxy-authorization",
    ],
    [
      { headers: { "transfer-encoding": "x" } },
      "cannot sign header transfer-encoding",
    ],
    [
      {
        headers: { "content-disposition": 'attachment; filename="résumé.pdf"' },
      },
      "header content-disposition: only printable ASCII can be signed; encode other text as RFC 5987 does",
    ],
    [
      { headers: { "x-amz-meta-title": "报告" } },
      "only printable ASCII can be signed",
    ],
    [
      { contentType: "text/plain; charset=ü" },
      "contentType: only printable ASCII can be signed",
    ],
    [
      { headers: { "content-length": "1" } },
      "cannot sign header content-length",
    ],
    [{ headers: { "bad name": "x" } }, "cannot sign header bad name"],
    [
      { headers: { "x-a": "1\r\nx-b: 2" } },
      "header x-a: only printable ASCII can be signed",
    ],
    [
      { contentType: "a/b", headers: { "Content-Type": "c/d" } },
      "give the Content-Type once",
    ],
    [{ headers: { "X-A": "1", "x-a": "2" } }, "header x-a is given twice."],
  ] as const)("presignPut refuses %p", async (options, message) => {
    expect(
      s3SignedUploads(CONFIG).presignPut("a", 60, options),
    ).rejects.toThrow(message);
  });

  test("a part's length must be 1 byte to 5 GiB", async () => {
    expect(
      s3SignedUploads(CONFIG).presignUploadPart("a", "u", 1, 60, {
        contentLength: 0,
      }),
    ).rejects.toThrow(
      "contentLength must be a whole number of bytes from 1 to",
    );
  });

  test.each([
    ["a/./b", "object key a/./b has a . or .. segment."],
    ["../b", "has a . or .. segment."],
    ["a\uD800b", "cannot hold a lone UTF-16 surrogate."],
  ])("refuses the key %p", async (key, message) => {
    expect(s3SignedUploads(CONFIG).presignGet(key, 60)).rejects.toThrow(
      message,
    );
  });

  test("an upload id missing from a 200 answer reports that status", async () => {
    const recorder = recordingFetch(
      () => new Response("<R/>", { status: 201 }),
    );
    const uploads = s3SignedUploads({ ...CONFIG, fetch: recorder.fetch });
    expect(uploads.createMultipartUpload("a")).rejects.toMatchObject({
      status: 201,
    });
  });
});

test("an RFC 5987 filename* is accepted and returned to send", async () => {
  const put = await s3SignedUploads(CONFIG).presignPut("a.pdf", 60, {
    headers: {
      "content-disposition":
        "attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf",
    },
  });
  expect(put.headers["content-disposition"]).toBe(
    "attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf",
  );
});

describe("s3SignedUploads multipart calls", () => {
  test("createMultipartUpload POSTs ?uploads= and reads the upload id", async () => {
    const xml =
      "<InitiateMultipartUploadResult><Bucket>uploads</Bucket><Key>big.mp4</Key><UploadId>id&amp;1</UploadId></InitiateMultipartUploadResult>";
    const recorder = recordingFetch(() => new Response(xml));
    const uploads = s3SignedUploads({ ...CONFIG, fetch: recorder.fetch });
    expect(
      await uploads.createMultipartUpload("big.mp4", {
        contentType: "video/mp4",
      }),
    ).toBe("id&1");
    const [sent] = recorder.sent;
    expect(sent?.url).toBe(
      "https://0123456789abcdef.r2.cloudflarestorage.com/uploads/big.mp4?uploads=",
    );
    expect(sent?.init.method).toBe("POST");
    const headers = headersOf(sent);
    expect(headers["content-type"]).toBe("video/mp4");
    expect(headers.authorization).toContain(
      "SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date,",
    );
  });

  test("completeMultipartUpload sends the parts in ascending order, ETags escaped", async () => {
    const recorder = recordingFetch(
      () => new Response("<CompleteMultipartUploadResult/>"),
    );
    const uploads = s3SignedUploads({ ...CONFIG, fetch: recorder.fetch });
    await uploads.completeMultipartUpload("big.mp4", "id1", [
      { partNumber: 2, etag: '"b"' },
      { partNumber: 1, etag: '"a"' },
    ]);
    const [sent] = recorder.sent;
    expect(sent?.url).toEndWith("/uploads/big.mp4?uploadId=id1");
    expect(sent?.init.body).toBe(
      "<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>&quot;a&quot;</ETag></Part><Part><PartNumber>2</PartNumber><ETag>&quot;b&quot;</ETag></Part></CompleteMultipartUpload>",
    );
  });

  test("completeMultipartUpload refuses no parts or a repeated part", async () => {
    const uploads = s3SignedUploads(CONFIG);
    expect(uploads.completeMultipartUpload("a", "u", [])).rejects.toThrow(
      "needs at least one part",
    );
    expect(
      uploads.completeMultipartUpload("a", "u", [
        { partNumber: 1, etag: "x" },
        { partNumber: 1, etag: "y" },
      ]),
    ).rejects.toThrow("part 1 is listed twice.");
  });

  test("a 200 answer holding an <Error> is a failure, with the S3 code", async () => {
    const recorder = recordingFetch(
      () =>
        new Response(
          "<Error><Code>InvalidPart</Code><Message>m</Message></Error>",
        ),
    );
    const uploads = s3SignedUploads({ ...CONFIG, fetch: recorder.fetch });
    const failure = uploads.completeMultipartUpload("a", "u", [
      { partNumber: 1, etag: "x" },
    ]);
    expect(failure).rejects.toBeInstanceOf(S3RequestError);
    expect(failure).rejects.toMatchObject({
      operation: "CompleteMultipartUpload",
      status: 200,
      code: "InvalidPart",
    });
  });

  test("abortMultipartUpload DELETEs the upload and maps a refusal", async () => {
    const recorder = recordingFetch(
      () =>
        new Response("<Error><Code>NoSuchUpload</Code></Error>", {
          status: 404,
        }),
    );
    const uploads = s3SignedUploads({ ...CONFIG, fetch: recorder.fetch });
    expect(uploads.abortMultipartUpload("a", "u")).rejects.toMatchObject({
      status: 404,
      code: "NoSuchUpload",
      message: "S3 AbortMultipartUpload failed with 404 (NoSuchUpload).",
    });
    expect(recorder.sent[0]?.init.method).toBe("DELETE");
    expect(recorder.sent[0]?.init.body).toBeUndefined();
  });
});
