import { afterEach, describe, expect, test } from "bun:test";
import { BORDER_WIDTH_CLASSES } from "@anbase/ui";
import { cleanup, render } from "@testing-library/react";
import { ContentSurface } from "../src/content-surface";

afterEach(cleanup);

function surfaceOf(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>(
    "[data-slot=content-surface]",
  );
  if (!el) throw new Error("surface not rendered");
  return el;
}

describe("ContentSurface", () => {
  test("defaults to a scrollable mono card surface without wrapping", () => {
    const { container } = render(<ContentSurface>log line</ContentSurface>);
    const surface = surfaceOf(container);
    expect(surface.textContent).toBe("log line");
    expect(surface.className).toContain("font-mono");
    expect(surface.className).toContain("overflow-auto");
    expect(surface.className).toContain("bg-card");
    expect(surface.className).toContain("whitespace-pre");
    expect(surface.className).not.toContain("whitespace-pre-wrap");
    expect(surface.style.maxHeight).toBe("");
  });

  test("the border follows --border-width", () => {
    const { container } = render(<ContentSurface>x</ContentSurface>);
    const classes = surfaceOf(container).className.split(" ");
    expect(classes).toContain(BORDER_WIDTH_CLASSES.all);
    expect(classes).not.toContain("border");
  });

  test("muted tone uses the muted background", () => {
    const { container } = render(
      <ContentSurface tone="muted">x</ContentSurface>,
    );
    const surface = surfaceOf(container);
    expect(surface.className).toContain("bg-muted/30");
    expect(surface.className).not.toContain("bg-card");
  });

  test("maxHeight is applied inline", () => {
    const { container } = render(
      <ContentSurface maxHeight="20rem">x</ContentSurface>,
    );
    expect(surfaceOf(container).style.maxHeight).toBe("20rem");
  });

  test("wrap switches to pre-wrap", () => {
    const { container } = render(<ContentSurface wrap>x</ContentSurface>);
    expect(surfaceOf(container).className).toContain("whitespace-pre-wrap");
  });
});
