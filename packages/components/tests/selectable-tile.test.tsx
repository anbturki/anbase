import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ACCENT_SIDES } from "../src/lib/selectable";
import { SelectableTile } from "../src/selectable-tile";

afterEach(cleanup);

describe("SelectableTile", () => {
  test("defaults to a left accent", () => {
    render(
      <SelectableTile selected={false} onClick={() => {}}>
        step one
      </SelectableTile>,
    );
    const tile = screen.getByRole("button", { name: "step one" });
    expect(tile.className).toContain("border-l-2");
    expect(tile.className).not.toContain("border-t-2");
    expect(tile.hasAttribute("aria-current")).toBe(false);
  });

  test("accentSide top moves the bar to the top edge", () => {
    render(
      <SelectableTile selected onClick={() => {}} accentSide="top">
        lane
      </SelectableTile>,
    );
    const tile = screen.getByRole("button", { name: "lane" });
    expect(tile.className).toContain("data-[selected=true]:border-t-primary");
    expect(tile.className).not.toContain("border-l-2");
    expect(tile.getAttribute("aria-current")).toBe("true");
  });

  test("every accent side renders a distinct bar", () => {
    const classes = ACCENT_SIDES.map((side) => {
      const { container } = render(
        <SelectableTile selected onClick={() => {}} accentSide={side}>
          {side}
        </SelectableTile>,
      );
      return container.querySelector("button")?.className;
    });
    expect(new Set(classes).size).toBe(ACCENT_SIDES.length);
  });

  test("calls onClick", () => {
    const onClick = mock(() => {});
    render(
      <SelectableTile selected={false} onClick={onClick}>
        x
      </SelectableTile>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
