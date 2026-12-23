import { describe, expect, test } from "bun:test";
import type { UrlTransform } from "streamdown";
import {
  DEFAULT_LINK_POLICY,
  isAllowedHref,
  isSameOriginPath,
  protocolSet,
  TEXT_DIRECTION,
  TEXT_DIRECTIONS,
  windowFeatures,
} from "../src/link-policy";
import { createUrlTransform } from "../src/markdown/url";

const anchor: Parameters<UrlTransform>[2] = {
  type: "element",
  tagName: "a",
  properties: {},
  children: [],
};

const policy = {
  protocols: DEFAULT_LINK_POLICY.protocols,
  relativeLinks: true,
};
const strict = { ...policy, relativeLinks: false };

const OFF_ORIGIN_PATHS = [
  "/\\evil.test",
  "/\\/evil.test",
  "/\t/evil.test",
  "/\n/evil.test",
  "/\r\\evil.test",
];

const DISGUISED_RELATIVE = ["  /\\evil.test", " /docs", "\u0001/docs"];

describe("isAllowedHref", () => {
  test("default protocols and fragments pass", () => {
    for (const href of [
      "https://a.test",
      "http://a.test/x",
      "mailto:a@b.test",
      "#part",
    ]) {
      expect(isAllowedHref(href, strict)).toBe(true);
    }
  });

  test("schemes outside the allowlist fail, including ones a URL parser accepts", () => {
    for (const href of [
      "javascript:alert(1)",
      " JaVa\tScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "ftp://files.test/x",
      "tel:+15550100",
      "blob:https://a.test/b",
      "vbscript:x",
      "https://relative.invalid/x",
      "",
    ]) {
      expect(isAllowedHref(href, policy)).toBe(false);
    }
  });

  test("same-origin paths pass only with relativeLinks", () => {
    for (const href of ["/docs", "./docs", "../docs", "/%5Cevil.test"]) {
      expect(isAllowedHref(href, policy)).toBe(true);
      expect(isAllowedHref(href, strict)).toBe(false);
    }
  });

  test("paths a browser resolves to another origin fail even with relativeLinks", () => {
    for (const href of [
      ...OFF_ORIGIN_PATHS,
      ...DISGUISED_RELATIVE,
      "//evil.test/x",
    ]) {
      expect(isAllowedHref(href, policy)).toBe(false);
    }
  });

  test("the resolution check matches what a browser does with the href", () => {
    for (const href of OFF_ORIGIN_PATHS) {
      expect(new URL(href, "https://site.test/a/").host).toBe("evil.test");
      expect(isSameOriginPath(href)).toBe(false);
    }
  });

  test("an explicit protocol set is honoured", () => {
    const allowed = protocolSet([" TEL: "]);
    expect(isAllowedHref("tel:123", strict, allowed)).toBe(true);
    expect(isAllowedHref("https://a.test", strict, allowed)).toBe(false);
  });
});

describe("the Markdown url transform uses the same policy", () => {
  test("link hrefs follow isAllowedHref", () => {
    const transform = createUrlTransform(
      DEFAULT_LINK_POLICY.protocols,
      ["https"],
      true,
    );
    for (const href of [...OFF_ORIGIN_PATHS, "ftp://files.test/x", "tel:1"]) {
      expect(transform(href, "href", anchor)).toBe("");
    }
    expect(transform("/docs", "href", anchor)).toBe("/docs");
  });
});

describe("shared constants", () => {
  test("TEXT_DIRECTION names every direction", () => {
    expect(Object.values(TEXT_DIRECTION).sort()).toEqual(
      [...TEXT_DIRECTIONS].sort(),
    );
  });

  test("windowFeatures mirrors rel", () => {
    expect(windowFeatures(DEFAULT_LINK_POLICY.rel)).toBe("noopener,noreferrer");
    expect(windowFeatures("opener")).toBe("");
    expect(windowFeatures("")).toBe("noopener");
    expect(windowFeatures("nofollow")).toBe("noopener");
    expect(windowFeatures("opener noopener")).toBe("noopener");
    expect(windowFeatures("OPENER noreferrer")).toBe("noopener,noreferrer");
  });
});
