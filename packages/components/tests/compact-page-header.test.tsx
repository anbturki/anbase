import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { CompactPageHeader } from "../src/compact-page-header";

afterEach(cleanup);

describe("CompactPageHeader", () => {
  test("renders the title", () => {
    render(<CompactPageHeader title="Invoice #1024" />);
    expect(screen.getByRole("heading", { name: "Invoice #1024" })).toBeTruthy();
  });

  test("renders a back link with the given href", () => {
    render(
      <CompactPageHeader title="Invoice #1024" back={{ href: "/invoices" }} />,
    );
    const back = screen.getByRole("link", { name: "Back" });
    expect(back.getAttribute("href")).toBe("/invoices");
  });

  test("renders meta entries separated by a divider", () => {
    render(
      <CompactPageHeader
        title="Invoice #1024"
        meta={[<span key="a">Paid</span>, <span key="b">$120.00</span>]}
      />,
    );
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(screen.getByText("$120.00")).toBeTruthy();
  });

  test("renders trailing content", () => {
    render(
      <CompactPageHeader
        title="Invoice #1024"
        trailing={<button type="button">Download</button>}
      />,
    );
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });
});

describe("CompactPageHeader size and titleAs", () => {
  test("defaults to a fixed-height row with an h1 title", () => {
    const { container } = render(<CompactPageHeader title="Invoice #1024" />);
    const header = container.querySelector("header");
    expect(header?.classList.contains("h-8")).toBe(true);
    expect(header?.classList.contains("flex-wrap")).toBe(false);
    const heading = screen.getByRole("heading", { name: "Invoice #1024" });
    expect(heading.tagName).toBe("H1");
    expect(heading.classList.contains("truncate")).toBe(true);
  });

  test("comfortable drops the fixed height for a wrapping row with a min height", () => {
    const { container } = render(
      <CompactPageHeader
        title="Invoice #1024"
        size="comfortable"
        meta={[<span key="a">Paid</span>]}
      />,
    );
    const header = container.querySelector("header");
    expect(header?.classList.contains("h-8")).toBe(false);
    expect(header?.classList.contains("min-h-8")).toBe(true);
    expect(header?.classList.contains("flex-wrap")).toBe(true);
    const heading = screen.getByRole("heading", { name: "Invoice #1024" });
    expect(heading.classList.contains("truncate")).toBe(false);
    expect(
      screen.getByText("Paid").parentElement?.classList.contains("flex-wrap"),
    ).toBe(true);
  });

  test("titleAs picks the heading level", () => {
    render(<CompactPageHeader title="Invoice #1024" titleAs="h2" />);
    expect(
      screen.getByRole("heading", { level: 2, name: "Invoice #1024" }),
    ).toBeTruthy();
  });

  test("titleAs span renders no heading at all", () => {
    render(<CompactPageHeader title="Invoice #1024" titleAs="span" />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("Invoice #1024").tagName).toBe("SPAN");
  });
});
