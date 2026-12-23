import { afterEach, describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { DEFAULT_BLOCK_EDITOR_OPTIONS } from "../src/constants";
import { isAllowedHref } from "../src/links";
import { configFor, editorExtensions } from "./normalize-fixtures";

const policy = {
  protocols: DEFAULT_BLOCK_EDITOR_OPTIONS.linkProtocols,
  relativeLinks: false,
};

// Tiptap's default isAllowedUri accepts these (@tiptap/extension-link
// link.ts isAllowedUri); anbase's allowlist must not.
const TIPTAP_ALLOWED = [
  "ftp://files.test/x",
  "tel:+15550100",
  "sms:+15550100",
  "xmpp:a@b.test",
];

describe("isAllowedHref", () => {
  test("allows the default web and mail protocols and fragments", () => {
    for (const href of [
      "https://a.test",
      "http://a.test/x",
      "mailto:a@b.test",
      "#part",
    ]) {
      expect(isAllowedHref(href, policy)).toBe(true);
    }
  });

  test("refuses script, data and other URLs however they are disguised", () => {
    for (const href of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " javascript:alert(1)",
      "java\tscript:alert(1)",
      "\u0001javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.test/x",
      "",
      ...TIPTAP_ALLOWED,
    ]) {
      expect(isAllowedHref(href, policy)).toBe(false);
    }
  });

  test("relative links follow relativeLinks and must stay on the origin", () => {
    const relative = { ...policy, relativeLinks: true };
    expect(isAllowedHref("/docs", policy)).toBe(false);
    expect(isAllowedHref("../docs", relative)).toBe(true);
    for (const href of ["/\\evil.test", "/\t/evil.test", "  /\\evil.test"]) {
      expect(isAllowedHref(href, relative)).toBe(false);
    }
  });

  test("protocols are normalised", () => {
    expect(isAllowedHref("tel:123", { ...policy, protocols: [" TEL: "] })).toBe(
      true,
    );
  });
});

describe("the editor's link mark", () => {
  let editor: Editor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  test("pasted HTML keeps only allowed links", () => {
    editor = new Editor({ extensions: editorExtensions(configFor()) });
    const anchors = [...TIPTAP_ALLOWED, "data:text/html,x", "https://a.test"]
      .map((href, index) => `<a href="${href}">l${index}</a>`)
      .join(" ");
    editor.view.pasteHTML(`<p>${anchors}</p>`);
    const hrefs = JSON.stringify(editor.getJSON()).match(/"href":"[^"]*"/g);
    expect(hrefs).toEqual(['"href":"https://a.test"']);
  });
});
