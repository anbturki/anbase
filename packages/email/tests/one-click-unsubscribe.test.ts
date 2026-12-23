import { describe, expect, test } from "bun:test";
import {
  InvalidUnsubscribeUrlError,
  LIST_UNSUBSCRIBE_HEADER,
  LIST_UNSUBSCRIBE_POST_HEADER,
  LIST_UNSUBSCRIBE_POST_VALUE,
  oneClickUnsubscribeHeaders,
} from "../src/one-click-unsubscribe";

describe("oneClickUnsubscribeHeaders", () => {
  test("emits both headers, since one without the other never activates", () => {
    expect(oneClickUnsubscribeHeaders("https://example.com/u/abc")).toEqual({
      [LIST_UNSUBSCRIBE_HEADER]: "<https://example.com/u/abc>",
      [LIST_UNSUBSCRIBE_POST_HEADER]: LIST_UNSUBSCRIBE_POST_VALUE,
    });
  });

  test("the post header carries the only value RFC 8058 defines", () => {
    expect(LIST_UNSUBSCRIBE_POST_VALUE).toBe("List-Unsubscribe=One-Click");
  });

  test("wraps the URI in angle brackets", () => {
    const headers = oneClickUnsubscribeHeaders("https://example.com/u");
    expect(headers[LIST_UNSUBSCRIBE_HEADER]).toStartWith("<");
    expect(headers[LIST_UNSUBSCRIBE_HEADER]).toEndWith(">");
  });

  // The transport will not catch this: a live probe had Cloudflare accept a
  // plain http:// URI and queue the message.
  test("refuses a non-HTTPS URL, which RFC 8058 section 3.1 requires", () => {
    expect(() => oneClickUnsubscribeHeaders("http://example.com/u")).toThrow(
      InvalidUnsubscribeUrlError,
    );
  });

  test("refuses a mailto URI, which is not one-click", () => {
    expect(() => oneClickUnsubscribeHeaders("mailto:u@example.com")).toThrow(
      InvalidUnsubscribeUrlError,
    );
  });

  test("refuses a relative or malformed URL", () => {
    expect(() => oneClickUnsubscribeHeaders("/unsubscribe")).toThrow(
      InvalidUnsubscribeUrlError,
    );
  });

  test("the error names the offending URL without inventing a value", () => {
    let caught: unknown;
    try {
      oneClickUnsubscribeHeaders("http://example.com/u");
    } catch (error) {
      caught = error;
    }
    expect((caught as Error).message).toInclude("http://example.com/u");
    expect((caught as Error).message).toInclude("HTTPS");
  });
});
