import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Check } from "lucide-react";
import { ICON_TILE_SIZES, IconTile } from "../src/icon-tile";

afterEach(cleanup);

function tile(container: HTMLElement): HTMLElement | null {
  return container.querySelector("[data-slot=icon-tile]");
}

describe("IconTile", () => {
  test("defaults to md with a muted tone and a solid edge", () => {
    const { container } = render(<IconTile icon={Check} />);
    const el = tile(container);
    expect(el?.className).toContain("size-6");
    expect(el?.className).toContain("bg-muted");
    expect(el?.className).not.toContain("border-dashed");
    expect(el?.querySelector("svg")?.getAttribute("class")).toContain(
      "size-3.5",
    );
  });

  test("sm shrinks the tile and the icon", () => {
    const { container } = render(<IconTile icon={Check} size="sm" />);
    const el = tile(container);
    expect(el?.className).toContain("size-5");
    expect(el?.querySelector("svg")?.getAttribute("class")).toContain("size-3");
  });

  test("each size maps to a distinct tile class", () => {
    const classes = ICON_TILE_SIZES.map((size) => {
      const { container } = render(<IconTile icon={Check} size={size} />);
      return tile(container)?.className;
    });
    expect(new Set(classes).size).toBe(ICON_TILE_SIZES.length);
  });

  test("a caller tone replaces the default tone", () => {
    const { container } = render(
      <IconTile icon={Check} tone="bg-emerald-500/15 text-emerald-600" />,
    );
    const el = tile(container);
    expect(el?.className).toContain("bg-emerald-500/15");
    expect(el?.className).not.toContain("bg-muted");
  });

  test("dashed adds a dashed border", () => {
    const { container } = render(<IconTile icon={Check} dashed />);
    expect(tile(container)?.className).toContain("border-dashed");
  });
});
