import { describe, expect, test } from "bun:test";
import {
  ContentTooLargeError,
  ERROR_CODES,
  makeUnsupportedMediaType,
  statusFor,
  throwAppError,
  throwUnsupportedMediaType,
  toErrorBody,
  UnsupportedMediaTypeError,
} from "../src/index";

describe("content errors (RFC 9110 sections 15.5.14 and 15.5.16)", () => {
  test("ContentTooLargeError answers 413 with the content_too_large code", () => {
    const error = new ContentTooLargeError();
    expect(error.status).toBe(413);
    expect(error.code).toBe("content_too_large");
    expect(error.name).toBe("ContentTooLargeError");
    expect(error.message).toBe("The request content is too large.");
  });

  test("UnsupportedMediaTypeError answers 415 with the unsupported_media_type code", () => {
    const error = new UnsupportedMediaTypeError();
    expect(error.status).toBe(415);
    expect(error.code).toBe("unsupported_media_type");
    expect(error.name).toBe("UnsupportedMediaTypeError");
    expect(error.message).toBe(
      "The request content is in an unsupported format.",
    );
  });

  test("both codes are in the closed set", () => {
    expect(ERROR_CODES).toContain("content_too_large");
    expect(ERROR_CODES).toContain("unsupported_media_type");
  });

  test("a code override keeps the status and reaches the wire body with the detail", () => {
    const error = new ContentTooLargeError(
      "The file is larger than 10 MB.",
      { maxBytes: 10_485_760 },
      "files.too_large",
    );
    expect(statusFor(error)).toBe(413);
    expect(toErrorBody(error, "req_1")).toEqual({
      code: "files.too_large",
      message: "The file is larger than 10 MB.",
      requestId: "req_1",
      issues: undefined,
      retryAfterMs: undefined,
      detail: { maxBytes: 10_485_760 },
    });
  });

  test("the options-object factories build both classes", () => {
    const made = makeUnsupportedMediaType({
      accepted: ["image/png", "image/jpeg"],
      code: "files.type_not_accepted",
    });
    expect(made).toBeInstanceOf(UnsupportedMediaTypeError);
    expect(made.status).toBe(415);
    expect(made.code).toBe("files.type_not_accepted");
    expect(made.accepted).toEqual(["image/png", "image/jpeg"]);
    expect(() => throwUnsupportedMediaType()).toThrow(
      UnsupportedMediaTypeError,
    );
    expect(() => throwAppError(ContentTooLargeError)).toThrow(
      ContentTooLargeError,
    );
  });

  test("UnsupportedMediaTypeError carries the accepted media types", () => {
    expect(
      new UnsupportedMediaTypeError(["application/json"]).accepted,
    ).toEqual(["application/json"]);
    expect(new UnsupportedMediaTypeError().accepted).toBeUndefined();
  });
});
