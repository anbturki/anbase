import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { Button } from "../src/button";
import { ExternalLink } from "../src/external-link";

afterEach(cleanup);

describe("ExternalLink", () => {
  test("opens in a new tab with a safe rel", () => {
    render(<ExternalLink href="https://example.com">Docs</ExternalLink>);
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("https://example.com");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer noopener");
  });

  test("announces that it opens in a new tab", () => {
    render(<ExternalLink href="https://example.com">Docs</ExternalLink>);
    expect(
      screen.getByRole("link", { name: "Docs (opens in new tab)" }),
    ).toBeTruthy();
  });

  test("the new-tab hint is overridable", () => {
    render(
      <ExternalLink href="https://example.com" newTabHint="(new window)">
        Docs
      </ExternalLink>,
    );
    expect(
      screen.getByRole("link", { name: "Docs (new window)" }),
    ).toBeTruthy();
  });

  test("renders a default icon, hidden from assistive tech", () => {
    const { container } = render(
      <ExternalLink href="https://example.com">Docs</ExternalLink>,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeTruthy();
    expect(svg?.closest("[aria-hidden='true']")).toBeTruthy();
  });

  test("accepts a custom icon", () => {
    render(
      <ExternalLink
        href="https://example.com"
        icon={<span data-testid="custom-icon" />}
      >
        Docs
      </ExternalLink>,
    );
    expect(screen.getByTestId("custom-icon")).toBeTruthy();
  });

  test("forwards its ref and composes under Button asChild", () => {
    const ref = createRef<HTMLAnchorElement>();
    render(
      <Button asChild variant="outline" size="sm">
        <ExternalLink ref={ref} href="https://example.com">
          Docs
        </ExternalLink>
      </Button>,
    );
    const link = screen.getByRole("link");
    expect(ref.current).toBe(link as HTMLAnchorElement);
    expect([...link.classList]).toContain("border-(--button-outline-border)");
    expect(link.getAttribute("target")).toBe("_blank");
  });
});
