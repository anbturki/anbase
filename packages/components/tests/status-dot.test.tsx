import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { StatusDot } from "../src/status-dot";

afterEach(cleanup);

describe("StatusDot", () => {
  test("is decorative and md-sized by default", () => {
    const { container } = render(<StatusDot tone="var(--success)" />);
    const dot = container.querySelector("span");
    expect(dot?.getAttribute("aria-hidden")).toBe("true");
    expect(dot?.getAttribute("role")).toBeNull();
    expect([...(dot?.classList ?? [])]).toContain("size-2");
  });

  test("applies the tone as an inline background, not a class", () => {
    const { container } = render(<StatusDot tone="#ff0000" />);
    const dot = container.querySelector("span");
    expect(dot?.getAttribute("style")).toContain("background: #ff0000");
  });

  test("accepts a token reference as the tone", () => {
    const { container } = render(<StatusDot tone="var(--destructive)" />);
    expect(container.querySelector("span")?.getAttribute("style")).toContain(
      "var(--destructive)",
    );
  });

  test("sm renders the smaller size", () => {
    const { container } = render(<StatusDot tone="red" size="sm" />);
    const classes = [...(container.querySelector("span")?.classList ?? [])];
    expect(classes).toContain("size-1.5");
    expect(classes).not.toContain("size-2");
  });

  test("a label exposes the dot to assistive tech", () => {
    render(<StatusDot tone="red" label="Failed" />);
    const dot = screen.getByRole("img", { name: "Failed" });
    expect(dot.getAttribute("aria-hidden")).toBeNull();
  });
});
