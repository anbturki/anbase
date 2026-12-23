import { describe, expect, test } from "bun:test";
import {
  ContentTooLargeError,
  MethodNotAllowedError,
  UnsupportedMediaTypeError,
} from "@anbase/errors";
import { createLogger } from "@anbase/logger";
import { Elysia } from "elysia";
import { errorPlugin, requestIdPlugin } from "../src/index";
import { clientCodeFor } from "../src/validation-status";

const logger = createLogger({ name: "test", level: "silent" });

function appThrowing(error: Error) {
  return new Elysia()
    .use(requestIdPlugin)
    .use(errorPlugin(logger))
    .post("/upload", () => {
      throw error;
    });
}

async function post(app: ReturnType<typeof appThrowing>) {
  const response = await app.handle(
    new Request("http://localhost/upload", { method: "POST" }),
  );
  const body: unknown = await response.json();
  return { status: response.status, headers: response.headers, body };
}

describe("errorPlugin with the content errors", () => {
  test("answers a ContentTooLargeError with 413, its code and its message", async () => {
    const error = new ContentTooLargeError(
      "The file is larger than 10 MB.",
      undefined,
      "files.too_large",
    );
    const { status, body } = await post(appThrowing(error));
    expect(status).toBe(413);
    expect(body).toMatchObject({
      code: "files.too_large",
      message: "The file is larger than 10 MB.",
    });
  });

  test("answers an UnsupportedMediaTypeError with 415", async () => {
    const { status, body } = await post(
      appThrowing(new UnsupportedMediaTypeError()),
    );
    expect(status).toBe(415);
    expect(body).toMatchObject({ code: "unsupported_media_type" });
  });

  test("sends the accepted media types in Accept", async () => {
    const error = new UnsupportedMediaTypeError(["image/png", "image/jpeg"]);
    const { headers } = await post(appThrowing(error));
    expect(headers.get("accept")).toBe("image/png, image/jpeg");
  });

  test("sends no Accept when the error names no media types", async () => {
    const { headers } = await post(
      appThrowing(new UnsupportedMediaTypeError()),
    );
    expect(headers.get("accept")).toBeNull();
  });

  test("a MethodNotAllowedError sends its allowed methods in Allow", async () => {
    const { status, headers } = await post(
      appThrowing(new MethodNotAllowedError(["GET", "HEAD"])),
    );
    expect(status).toBe(405);
    expect(headers.get("allow")).toBe("GET, HEAD");
  });

  test("a validation status overridden to 413 or 415 reads the matching code", () => {
    expect(clientCodeFor(413)).toBe("content_too_large");
    expect(clientCodeFor(415)).toBe("unsupported_media_type");
  });
});
