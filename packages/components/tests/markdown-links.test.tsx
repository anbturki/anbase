import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { Markdown, MarkdownLink } from "../src/markdown";

afterEach(cleanup);

function middleClick(element: Element): boolean {
  const event = new MouseEvent("auxclick", {
    bubbles: true,
    cancelable: true,
    button: 1,
  });
  return fireEvent(element, event);
}

describe("links", () => {
  test("only http(s) links get target, rel and the new-tab hint", () => {
    const { container } = render(
      <Markdown text="[w](https://a.example) [m](mailto:a@b.example)" />,
    );
    const [web, mail] = [...container.querySelectorAll("a")];
    expect(web?.getAttribute("target")).toBe("_blank");
    expect(mail?.getAttribute("target")).toBeNull();
    expect(mail?.getAttribute("rel")).toBeNull();
    expect(mail?.querySelector(".sr-only")).toBeNull();
  });

  test("onExternalLink replaces navigation, for click and middle click", () => {
    const onExternalLink = mock((_url: string) => {});
    const { container } = render(
      <Markdown
        onExternalLink={onExternalLink}
        text="[a](https://a.example/x) [m](mailto:a@b.example)"
      />,
    );
    const [web, mail] = [...container.querySelectorAll("a")];
    expect(web && fireEvent.click(web)).toBe(false);
    expect(web && middleClick(web)).toBe(false);
    expect(mail && fireEvent.click(mail)).toBe(true);
    expect(onExternalLink.mock.calls).toEqual([
      ["https://a.example/x"],
      ["https://a.example/x"],
    ]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  test("the confirm dialog opens through onOpenLink, and middle click asks too", () => {
    const onOpenLink = mock((_url: string, _target: string) => {});
    const { container } = render(
      <Markdown
        confirmExternalLinks
        onOpenLink={onOpenLink}
        linkTarget="_self"
        text="[a](https://a.example/x)"
      />,
    );
    const link = container.querySelector("a");
    expect(link && middleClick(link)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Open link" }));
    expect(onOpenLink).toHaveBeenCalledWith("https://a.example/x", "_self");
  });

  test("window.open features follow linkRel", () => {
    const open = spyOn(window, "open").mockImplementation(() => null);
    const { container } = render(
      <Markdown
        confirmExternalLinks
        linkRel="nofollow"
        text="[a](https://a.example/x)"
      />,
    );
    const link = container.querySelector("a");
    if (link) fireEvent.click(link);
    fireEvent.click(screen.getByRole("button", { name: "Open link" }));
    expect(open).toHaveBeenCalledWith(
      "https://a.example/x",
      "_blank",
      "noopener",
    );
    open.mockRestore();
  });

  test("relative and fragment links render through linkComponent", () => {
    function RouterLink(props: ComponentProps<"a">) {
      return <a data-router="" {...props} />;
    }
    const { container } = render(
      <Markdown
        relativeLinks
        linkComponent={RouterLink}
        idPrefix="m-"
        text={"[docs](/docs) [ext](https://a.example) n[^1]\n\n[^1]: x"}
      />,
    );
    const routed = [...container.querySelectorAll("a[data-router]")].map((a) =>
      a.getAttribute("href"),
    );
    expect(routed).toContain("/docs");
    expect(routed).toContain("#m-fn-1");
    expect(routed).not.toContain("https://a.example/");
  });

  test("a components.a override can wrap the exported MarkdownLink", () => {
    function Tracked(props: ComponentProps<"a">) {
      return (
        <span data-testid="wrap">
          <MarkdownLink {...props} />
        </span>
      );
    }
    render(
      <Markdown components={{ a: Tracked }} text="[a](https://a.example)" />,
    );
    expect(
      screen.getByTestId("wrap").querySelector("a")?.getAttribute("rel"),
    ).toBe("noopener noreferrer nofollow");
  });

  test.each([["//evil.example/x"], ["</\\/evil.example>"]])(
    "an off-origin path %p is blocked whether or not relativeLinks is on",
    (href) => {
      for (const relativeLinks of [false, true]) {
        const { container } = render(
          <Markdown relativeLinks={relativeLinks} text={`[p](${href})`} />,
        );
        expect(container.querySelector("a")).toBeNull();
        expect(
          container.querySelector("[data-slot='markdown-blocked']")
            ?.textContent,
        ).toBe("p");
        cleanup();
      }
    },
  );

  test("dot-relative links keep the href as written, so the browser resolves it against the page", () => {
    const { container } = render(
      <Markdown
        relativeLinks
        text="[a](./guide) [b](../up/x?q=1#h) [c](/root)"
      />,
    );
    expect(
      [...container.querySelectorAll("a")].map((a) => a.getAttribute("href")),
    ).toEqual(["./guide", "../up/x?q=1#h", "/root"]);
  });

  test("dot-relative links stay blocked without relativeLinks", () => {
    const { container } = render(<Markdown text="[a](./guide) [b](../x)" />);
    expect(container.querySelector("a")).toBeNull();
  });

  test("an upper-case scheme is normalised, not blocked", () => {
    const { container } = render(
      <Markdown text="[a](HTTPS://a.example/X) [j](JAVASCRIPT:alert(1))" />,
    );
    const hrefs = [...container.querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toEqual(["https://a.example/X"]);
  });

  test.each([["https:"], ["HTTPS"]])("linkProtocols accepts %p", (protocol) => {
    const { container } = render(
      <Markdown
        linkProtocols={[protocol]}
        text="[a](https://a.example) [m](mailto:a@b.example)"
      />,
    );
    expect(
      [...container.querySelectorAll("a")].map((a) => a.getAttribute("href")),
    ).toEqual(["https://a.example/"]);
  });

  test("a blocked link renders as a marked span", () => {
    const { container } = render(<Markdown text="[x](/relative)" />);
    expect(
      container.querySelector("[data-slot='markdown-blocked']")?.textContent,
    ).toBe("x");
  });
});
