import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { NavGroupLabel } from "../src/nav-group-label";

afterEach(cleanup);

describe("NavGroupLabel", () => {
  test("renders the label alone by default", () => {
    const { container } = render(<NavGroupLabel label="Workflows" />);
    expect(screen.getByText("Workflows")).toBeTruthy();
    expect(container.firstElementChild?.childElementCount).toBe(1);
  });

  test("accepts a ReactNode label", () => {
    render(<NavGroupLabel label={<em>Workflows</em>} />);
    expect(screen.getByText("Workflows").tagName).toBe("EM");
  });

  test("renders a count as muted tabular numerals after the label", () => {
    render(<NavGroupLabel label="Workflows" count={12} />);
    const count = screen.getByText("12");
    expect(count.classList.contains("tabular-nums")).toBe(true);
    expect(count.classList.contains("text-muted-foreground/70")).toBe(true);
    expect(count.previousElementSibling?.textContent).toBe("Workflows");
  });

  test("renders a zero count", () => {
    render(<NavGroupLabel label="Workflows" count={0} />);
    expect(screen.getByText("0")).toBeTruthy();
  });

  test("right-aligns trailing content", () => {
    render(
      <NavGroupLabel
        label="Workflows"
        trailing={<button type="button">Add</button>}
      />,
    );
    const slot = screen.getByRole("button", { name: "Add" }).parentElement;
    expect(slot?.classList.contains("ml-auto")).toBe(true);
  });
});
