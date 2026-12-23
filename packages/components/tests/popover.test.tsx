import { afterEach, describe, expect, test } from "bun:test";
import { BORDER_WIDTH_CLASSES, SURFACE_ANIMATION_CLASSES } from "@anbase/ui";
import { cleanup, render, screen } from "@testing-library/react";
import {
  POPOVER_SURFACE_CLASSES,
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "../src/popover";

afterEach(cleanup);

describe("Popover", () => {
  test("renders a trigger, content stays unmounted until opened", () => {
    render(
      <Popover>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverContent>Panel body</PopoverContent>
      </Popover>,
    );
    expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
    expect(screen.queryByText("Panel body")).toBeNull();
  });

  test("positions against an anchor other than the trigger", () => {
    render(
      <Popover open>
        <PopoverAnchor>
          <span>Anchor</span>
        </PopoverAnchor>
        <PopoverContent>Panel body</PopoverContent>
      </Popover>,
    );
    expect(screen.getByText("Anchor")).toBeTruthy();
    expect(screen.getByText("Panel body")).toBeTruthy();
  });
});

describe("POPOVER_SURFACE_CLASSES", () => {
  test("PopoverContent renders the same classes as before the extraction", () => {
    render(
      <Popover open>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverContent>Panel body</PopoverContent>
      </Popover>,
    );
    const content = screen.getByText("Panel body");
    expect(content.getAttribute("class")).toBe(
      `z-50 max-h-(--radix-popover-content-available-height) w-72 overflow-x-hidden overflow-y-auto rounded-lg ${BORDER_WIDTH_CLASSES.all} border-border bg-popover p-4 text-popover-foreground shadow-md outline-hidden origin-(--radix-popover-content-transform-origin) ${SURFACE_ANIMATION_CLASSES}`,
    );
    expect(content.getAttribute("class")).toContain(POPOVER_SURFACE_CLASSES);
  });
});
