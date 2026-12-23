import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Toolbar } from "../src/toolbar";

afterEach(cleanup);

describe("Toolbar", () => {
  test("renders the strip classes around left content", () => {
    const { container } = render(<Toolbar>Runs</Toolbar>);
    const bar = container.firstElementChild;
    const classes = [...(bar?.classList ?? [])];
    for (const c of [
      "flex",
      "shrink-0",
      "items-center",
      "gap-2",
      "border-b",
      "px-4",
      "py-2",
    ]) {
      expect(classes).toContain(c);
    }
    expect(screen.getByText("Runs")).toBeTruthy();
  });

  test("omits the actions wrapper when there are no actions", () => {
    const { container } = render(<Toolbar>Runs</Toolbar>);
    expect(container.querySelector(".ml-auto")).toBeNull();
  });

  test("pushes actions to the right", () => {
    render(
      <Toolbar actions={<button type="button">Filter</button>}>Runs</Toolbar>,
    );
    const wrapper = screen.getByRole("button", {
      name: "Filter",
    }).parentElement;
    expect([...(wrapper?.classList ?? [])]).toContain("ml-auto");
  });

  test("merges a caller className", () => {
    const { container } = render(<Toolbar className="px-2">Runs</Toolbar>);
    const classes = [...(container.firstElementChild?.classList ?? [])];
    expect(classes).toContain("px-2");
    expect(classes).not.toContain("px-4");
  });
});
