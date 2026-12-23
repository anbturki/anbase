import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Tooltip } from "../src/tooltip";

afterEach(cleanup);

describe("Tooltip", () => {
  test("renders the trigger and, when open, the content", () => {
    render(
      <Tooltip content="Helpful text" defaultOpen>
        <button type="button">Hover me</button>
      </Tooltip>,
    );

    expect(screen.getByText("Hover me")).toBeTruthy();
    expect(screen.getByText("Helpful text")).toBeTruthy();
  });

  test("styles the content with the popover surface classes", () => {
    render(
      <Tooltip content="Helpful text" defaultOpen>
        <button type="button">Hover me</button>
      </Tooltip>,
    );

    const content = screen.getByText("Helpful text");
    expect(content.className).toInclude("bg-popover");
    expect(content.className).toInclude("rounded-md");
  });
});

describe("Tooltip placement", () => {
  // Without forwarding, an icon-only control could not put its label anywhere
  // but the default side, so callers had to drop to the primitives.
  test("forwards side to the content", () => {
    render(
      <Tooltip open content="Settings" side="right">
        <button type="button">icon</button>
      </Tooltip>,
    );

    expect(screen.getByRole("tooltip").getAttribute("data-side")).toBe("right");
  });

  test("forwards align to the content", () => {
    render(
      <Tooltip open content="Settings" side="right" align="start">
        <button type="button">icon</button>
      </Tooltip>,
    );

    expect(screen.getByRole("tooltip").getAttribute("data-align")).toBe(
      "start",
    );
  });
});
