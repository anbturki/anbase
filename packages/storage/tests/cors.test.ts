import { describe, expect, test } from "bun:test";
import { directUploadCors } from "../src/cors";

describe("directUploadCors", () => {
  test("defaults allow PUT with a Content-Type and expose ETag for an hour", () => {
    expect(directUploadCors({ origins: ["https://app.example.com"] })).toEqual({
      rules: [
        {
          allowed: {
            origins: ["https://app.example.com"],
            methods: ["PUT"],
            headers: ["content-type"],
          },
          exposeHeaders: ["ETag"],
          maxAgeSeconds: 3600,
        },
      ],
    });
  });

  test("every field can be set", () => {
    const [rule] = directUploadCors({
      origins: ["https://a.example", "https://b.example"],
      methods: ["GET", "PUT"],
      headers: ["content-type", "x-amz-checksum-sha256"],
      exposeHeaders: ["ETag", "x-amz-version-id"],
      maxAgeSeconds: 60,
    }).rules;
    expect(rule).toEqual({
      allowed: {
        origins: ["https://a.example", "https://b.example"],
        methods: ["GET", "PUT"],
        headers: ["content-type", "x-amz-checksum-sha256"],
      },
      exposeHeaders: ["ETag", "x-amz-version-id"],
      maxAgeSeconds: 60,
    });
  });

  test("refuses an empty origin list", () => {
    expect(() => directUploadCors({ origins: [] })).toThrow(
      "name at least one origin",
    );
  });

  test("takes * or an http(s) origin with no path, and a max age up to 86400", () => {
    expect(
      directUploadCors({ origins: ["*"] }).rules[0]?.allowed.origins,
    ).toEqual(["*"]);
    expect(() =>
      directUploadCors({ origins: ["https://a.example/x"] }),
    ).toThrow(
      "https://a.example/x is not * or an http(s) origin with no path.",
    );
    expect(() =>
      directUploadCors({ origins: ["*"], maxAgeSeconds: 86_401 }),
    ).toThrow("maxAgeSeconds must be a whole number from 0 to 86400");
  });
});
