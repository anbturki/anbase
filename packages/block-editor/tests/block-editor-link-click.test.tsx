import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup } from "@testing-library/react";
import type { JSONContent } from "@tiptap/core";
import type { BlockEditorProps } from "../src/block-editor-props";
import { doc, paragraph, renderEditor, settle } from "./helpers";

afterEach(cleanup);

const linked = (href: string): JSONContent =>
  doc(
    paragraph({
      type: "text",
      text: "site",
      marks: [{ type: "link", attrs: { href } }],
    }),
  );

async function clickLink(props: BlockEditorProps, href = "https://ok.test") {
  const { content, editor } = await renderEditor({
    defaultValue: linked(href),
    ...props,
  });
  const anchor = content.querySelector("a");
  if (anchor === null) throw new Error("link did not render");
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  let prevented = false;
  // Records what the editor decided, then stops happy-dom following the link.
  const record = (clicked: Event) => {
    prevented = clicked.defaultPrevented;
    clicked.preventDefault();
  };
  document.addEventListener("click", record, { once: true });
  await settle(() => {
    anchor.dispatchEvent(event);
  });
  return { prevented, editor };
}

describe("BlockEditor link clicks", () => {
  test("off by default: nothing opens and the click is left alone", async () => {
    const onOpenLink = mock();
    const { prevented } = await clickLink({ onOpenLink });
    expect(onOpenLink).not.toHaveBeenCalled();
    expect(prevented).toBe(false);
  });

  test("openLinksOnClick routes the click through onOpenLink with the target", async () => {
    const onOpenLink = mock();
    const { prevented, editor } = await clickLink({
      openLinksOnClick: true,
      onOpenLink,
    });
    expect(onOpenLink).toHaveBeenCalledWith("https://ok.test", "_blank");
    expect(prevented).toBe(true);
    const link = editor.extensionManager.extensions.find(
      (extension) => extension.name === "link",
    );
    expect(link?.options.openOnClick).toBe(false);
  });

  test("a read-only editor opens through onOpenLink instead of the browser", async () => {
    const onOpenLink = mock();
    const { prevented } = await clickLink({
      openLinksOnClick: true,
      readOnly: true,
      onOpenLink,
    });
    expect(onOpenLink).toHaveBeenCalledTimes(1);
    expect(prevented).toBe(true);
  });

  test("an href outside the link policy is never opened", async () => {
    const onOpenLink = mock();
    const { content } = await renderEditor({
      openLinksOnClick: true,
      onOpenLink,
      defaultValue: linked("https://ok.test"),
    });
    const anchor = content.querySelector("a");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    await settle(() => {
      anchor?.setAttribute("href", "javascript:alert(1)");
      anchor?.dispatchEvent(event);
    });
    expect(onOpenLink).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  test("the default opener passes noopener derived from linkRel", async () => {
    const open = mock();
    const original = window.open;
    window.open = open;
    try {
      await clickLink({ openLinksOnClick: true });
      await clickLink({ openLinksOnClick: true, linkRel: "opener" });
    } finally {
      window.open = original;
    }
    expect(open.mock.calls).toEqual([
      ["https://ok.test", "_blank", "noopener,noreferrer"],
      ["https://ok.test", "_blank", ""],
    ]);
  });
});
