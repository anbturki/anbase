import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { UrlTransform } from "streamdown";
import { windowFeatures } from "../src/link-policy";
import { Markdown } from "../src/markdown";
import { DEFAULT_MARKDOWN } from "../src/markdown/constants";
import { createUrlTransform } from "../src/markdown/url";

afterEach(cleanup);

function hrefs(container: HTMLElement): string[] {
  return [...container.querySelectorAll("a")].map(
    (a) => a.getAttribute("href") ?? "",
  );
}

describe("Markdown security defaults", () => {
  test("raw HTML renders as text, never as elements", () => {
    const { container } = render(
      <Markdown
        text={
          '<script>alert(1)</script> <img src=x onerror="alert(1)"> <b>bold</b>'
        }
      />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.textContent).toContain("<b>bold</b>");
  });

  test.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox(1)",
    "ftp://example.com/file",
    "tel:+15555550100",
    "file:///etc/passwd",
  ])("a %s link is neutralised to its text", (url) => {
    const { container } = render(<Markdown text={`[click me](${url})`} />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("click me");
    expect(container.textContent).not.toContain("[blocked]");
  });

  test("http, https and mailto links render", () => {
    const { container } = render(
      <Markdown text="[a](http://a.example) [b](https://b.example) [c](mailto:c@example.com)" />,
    );
    expect(hrefs(container)).toEqual([
      "http://a.example/",
      "https://b.example/",
      "mailto:c@example.com",
    ]);
  });

  test("external links get rel and target", () => {
    const { container } = render(<Markdown text="[a](https://a.example)" />);
    const link = container.querySelector("a");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(link?.getAttribute("target")).toBe("_blank");
  });

  test("images are off by default and show their alt text", () => {
    const { container } = render(
      <Markdown text="![a tracker](https://t.example/p.gif)" />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("a tracker");
  });

  test("allow-listed images render; other origins do not", () => {
    const { container } = render(
      <Markdown
        imageOrigins={["https://img.example"]}
        text="![ok](https://img.example/a.png) ![no](https://img.example.evil.com/b.png)"
      />,
    );
    const images = [...container.querySelectorAll("img")];
    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      "https://img.example/a.png",
    ]);
    expect(images[0]?.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(container.textContent).toContain("no");
  });

  test("data: images stay blocked even with every origin allowed", () => {
    const { container } = render(
      <Markdown
        imageOrigins={["*"]}
        text="![pixel](data:image/png;base64,iVBORw0KGgo=)"
      />,
    );
    expect(container.querySelector("img")).toBeNull();
  });

  test("link origins match on the parsed origin, not the prefix", () => {
    const { container } = render(
      <Markdown
        linkOrigins={["https://allowed.example"]}
        text="[ok](https://allowed.example/a) [evil](https://allowed.example.evil.com/a)"
      />,
    );
    expect(hrefs(container)).toEqual(["https://allowed.example/a"]);
  });

  test("relative links are blocked unless relativeLinks is set", () => {
    const blocked = render(
      <Markdown text="[docs](/docs) [up](../x) [proto](//evil.example)" />,
    );
    expect(blocked.container.querySelector("a")).toBeNull();
    cleanup();
    const { container } = render(
      <Markdown relativeLinks text="[docs](/docs)" />,
    );
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/docs");
    expect(link?.getAttribute("target")).toBeNull();
  });

  test("an empty protocol list blocks every link", () => {
    const { container } = render(
      <Markdown
        linkProtocols={[]}
        text="[a](https://a.example) [b](irc://b.example)"
      />,
    );
    expect(container.querySelector("a")).toBeNull();
  });
});

describe("window.open features", () => {
  test.each([
    [DEFAULT_MARKDOWN.linkRel, "noopener,noreferrer"],
    ["nofollow", "noopener"],
    ["opener", ""],
    ["opener noopener", "noopener"],
    ["noreferrer", "noopener,noreferrer"],
    ["opener noreferrer", "noopener,noreferrer"],
  ])("rel %p opens with %p", (rel, features) => {
    expect(windowFeatures(rel)).toBe(features);
  });
});

describe("data: images", () => {
  test("a rendered data: image stays blocked when imageProtocols lists data", () => {
    const { container } = render(
      <Markdown
        imageOrigins={["*"]}
        imageProtocols={["https", "data"]}
        text="![pixel](data:image/png;base64,iVBORw0KGgo=)"
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("pixel");
  });

  test("the url transform drops a data: src even when imageProtocols lists data", () => {
    const transform = createUrlTransform(["https"], ["https", "DATA:"], false);
    const img: Parameters<UrlTransform>[2] = {
      type: "element",
      tagName: "img",
      properties: {},
      children: [],
    };
    expect(transform("data:image/png;base64,iVBORw0KGgo=", "src", img)).toBe(
      "",
    );
    expect(transform("https://img.example/a.png", "src", img)).toBe(
      "https://img.example/a.png",
    );
  });
});
