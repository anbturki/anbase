import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../src/dropdown-menu";

afterEach(cleanup);

describe("DropdownMenu", () => {
  test("renders a trigger, menu content stays unmounted until opened", () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Options</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Edit</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(screen.getByRole("button", { name: "Options" })).toBeTruthy();
    expect(screen.queryByText("Edit")).toBeNull();
  });
});

describe("DropdownMenu selection-indicator side", () => {
  function renderMenu(indicatorSide?: "left" | "right") {
    return render(
      <DropdownMenu open>
        <DropdownMenuTrigger>open</DropdownMenuTrigger>
        <DropdownMenuContent indicatorSide={indicatorSide}>
          <DropdownMenuCheckboxItem checked data-testid="checkbox">
            Checkbox
          </DropdownMenuCheckboxItem>
          <DropdownMenuRadioItem value="a" data-testid="radio">
            Radio
          </DropdownMenuRadioItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
  }

  test("defaults to the left, so existing menus do not move", () => {
    renderMenu();
    for (const id of ["checkbox", "radio"]) {
      const classes = [...screen.getByTestId(id).classList];
      expect(classes).toContain("pl-8");
      expect(classes).toContain("pr-2");
    }
  });

  // The padding has to move with the indicator or the label runs under it.
  test("right moves the padding as well as the tick", () => {
    renderMenu("right");
    for (const id of ["checkbox", "radio"]) {
      const classes = [...screen.getByTestId(id).classList];
      expect(classes).toContain("pr-8");
      expect(classes).toContain("pl-2");
      expect(classes).not.toContain("pl-8");
    }
  });

  test("the indicator span follows the chosen side", () => {
    const { unmount } = renderMenu("right");
    const rightSpan = screen.getByTestId("checkbox").querySelector("span");
    expect([...(rightSpan?.classList ?? [])]).toContain("right-2");
    unmount();

    renderMenu("left");
    const leftSpan = screen.getByTestId("checkbox").querySelector("span");
    expect([...(leftSpan?.classList ?? [])]).toContain("left-2");
  });
});

describe("DropdownMenu icons", () => {
  test("items space, size and mute a bare icon; indicators keep their own size", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem data-testid="item">Rename</DropdownMenuItem>
          <DropdownMenuCheckboxItem checked data-testid="checkbox">
            Checkbox
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const classes = [...screen.getByTestId("item").classList];
    for (const expected of [
      "gap-(--control-gap)",
      "[&_svg]:shrink-0",
      "[&_svg:not([class*='size-'])]:size-(--control-icon-sm)",
      "[&_svg:not([class*='text-'])]:text-muted-foreground",
    ]) {
      expect(classes).toContain(expected);
    }
    const tick = screen.getByTestId("checkbox").querySelector("svg");
    expect(tick?.getAttribute("class")).toInclude("size-4");
  });
});

describe("DropdownMenuItem variant", () => {
  test("defaults to the default variant with no destructive styling classes", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem data-testid="item">Rename</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const item = screen.getByTestId("item");
    expect(item.getAttribute("data-variant")).toBe("default");
  });

  test("destructive variant sets data-variant for the destructive styling to target", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem data-testid="item" variant="destructive">
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const item = screen.getByTestId("item");
    expect(item.getAttribute("data-variant")).toBe("destructive");
    expect(item.className).toInclude(
      "data-[variant=destructive]:text-destructive",
    );
  });
});

describe("DropdownMenuShortcut", () => {
  test("renders as a right-aligned, muted span", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>
            Save
            <DropdownMenuShortcut data-testid="shortcut">
              ⌘S
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const shortcut = screen.getByTestId("shortcut");
    expect(shortcut.getAttribute("data-slot")).toBe("dropdown-menu-shortcut");
    expect(shortcut.className).toInclude("ml-auto");
    expect(shortcut.className).toInclude("text-muted-foreground");
  });

  test("DropdownMenuItem carries the group marker its recolor selector targets", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem data-testid="item">Save</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(screen.getByTestId("item").className).toInclude(
      "group/dropdown-menu-item",
    );
  });
});

describe("DropdownMenuGroup", () => {
  test("wraps its items in a role=group element", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Account</DropdownMenuLabel>
            <DropdownMenuItem>Settings</DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const group = screen.getByRole("group");
    expect(
      group.contains(screen.getByRole("menuitem", { name: "Settings" })),
    ).toBe(true);
  });
});
