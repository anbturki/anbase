import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Markdown } from "../src/markdown";

afterEach(cleanup);

describe("Markdown links and labels", () => {
  test("new-tab links carry the hint; other targets do not", () => {
    const blank = render(
      <Markdown
        labels={{ newTabHint: "(neues Fenster)" }}
        text="[a](https://a.example)"
      />,
    );
    expect(blank.container.querySelector("a .sr-only")?.textContent).toBe(
      " (neues Fenster)",
    );
    cleanup();
    const self = render(
      <Markdown linkTarget="_self" text="[a](https://a.example)" />,
    );
    expect(self.container.querySelector("a .sr-only")).toBeNull();
  });

  test("blockedLinks='remove' drops a blocked link and its text", () => {
    const { container } = render(
      <Markdown
        blockedLinks="remove"
        text="before [evil](javascript:x) after"
      />,
    );
    expect(container.textContent).not.toContain("evil");
  });

  test("labels.footnotes and footnoteBack replace the footnote copy", () => {
    const { container } = render(
      <Markdown
        labels={{ footnotes: "Notes", footnoteBack: "Back" }}
        text={"a[^1]\n\n[^1]: b"}
      />,
    );
    expect(container.textContent).toContain("Notes");
    expect(
      container
        .querySelector("[data-footnote-backref]")
        ?.getAttribute("aria-label"),
    ).toBe("Back");
  });

  test("links open normally unless confirmExternalLinks is set", () => {
    const { container } = render(<Markdown text="[a](https://a.example)" />);
    const link = container.querySelector("a");
    expect(link && fireEvent.click(link)).toBe(true);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  test("confirmExternalLinks asks first and opens the URL on confirm", () => {
    const open = spyOn(window, "open").mockImplementation(() => null);
    const { container } = render(
      <Markdown
        confirmExternalLinks
        labels={{
          confirmOpen: "Go",
          confirmDescription: (url) => `Leaving for ${url}`,
        }}
        text="[a](https://a.example/x)"
      />,
    );
    const link = container.querySelector("a");
    expect(link && fireEvent.click(link)).toBe(false);
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "Leaving for https://a.example/x",
    );
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(open).toHaveBeenCalledWith(
      "https://a.example/x",
      "_blank",
      "noopener,noreferrer",
    );
    open.mockRestore();
  });
});
