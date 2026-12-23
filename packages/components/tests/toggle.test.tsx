import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Toggle } from "../src/toggle";

afterEach(cleanup);

describe("Toggle", () => {
  test("defaultPressed reflects via data-state", () => {
    render(<Toggle aria-label="bold" defaultPressed />);
    const toggle = screen.getByRole("button", { name: "bold" });
    expect(toggle.getAttribute("data-state")).toBe("on");
  });

  test("outline variant renders a border", () => {
    render(<Toggle aria-label="italic" variant="outline" />);
    const toggle = screen.getByRole("button", { name: "italic" });
    expect(toggle.className).toInclude("border-input");
  });
});
