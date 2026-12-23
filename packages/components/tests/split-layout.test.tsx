import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import {
  SPLIT_LIST_WIDTHS,
  SPLIT_STACK_BREAKPOINTS,
  SplitLayout,
} from "../src/split-layout";

afterEach(cleanup);

function panes(container: HTMLElement) {
  return {
    root: container.querySelector("[data-slot=split-layout]"),
    list: container.querySelector("[data-slot=split-layout-list]"),
    detail: container.querySelector("[data-slot=split-layout-detail]"),
  };
}

describe("SplitLayout", () => {
  test("renders both panes, each its own scroll region", () => {
    const { container, getByText } = render(
      <SplitLayout list="the list" detail="the detail" />,
    );
    const { root, list, detail } = panes(container);
    expect(getByText("the list")).toBeTruthy();
    expect(getByText("the detail")).toBeTruthy();
    expect(list?.className).toContain("overflow-auto");
    expect(list?.className).toContain("min-h-0");
    expect(detail?.className).toContain("overflow-auto");
    expect(detail?.className).toContain("flex-1");
    expect(root?.className).toContain("flex-1");
  });

  test("defaults to the one-third list width and never stacks", () => {
    const { container } = render(<SplitLayout list="l" detail="d" />);
    const { root, list } = panes(container);
    expect(list?.className).toContain("w-1/3");
    expect(list?.className).toContain("xl:w-1/4");
    expect(root?.className).not.toContain("flex-col");
  });

  test("no class anchors a height to the viewport", () => {
    for (const stackBelow of SPLIT_STACK_BREAKPOINTS) {
      const { container } = render(
        <SplitLayout list="l" detail="d" stackBelow={stackBelow} />,
      );
      expect(container.innerHTML).not.toContain("vh");
      cleanup();
    }
  });

  test("each listWidth maps to a distinct width", () => {
    const classes = SPLIT_LIST_WIDTHS.map((listWidth) => {
      const { container } = render(
        <SplitLayout list="l" detail="d" listWidth={listWidth} />,
      );
      const className = panes(container).list?.className;
      cleanup();
      return className;
    });
    expect(new Set(classes).size).toBe(SPLIT_LIST_WIDTHS.length);
  });

  test("stackBelow stacks the panes under that breakpoint", () => {
    const { container } = render(
      <SplitLayout list="l" detail="d" stackBelow="md" />,
    );
    const { root, list } = panes(container);
    expect(root?.className).toContain("max-md:flex-col");
    expect(list?.className).toContain("max-md:w-full");
    expect(list?.className).toContain("max-md:flex-1");
  });
});
