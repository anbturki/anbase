import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  RESIZABLE_SPLIT_LIST_PERCENT,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  ResizableSplitLayout,
} from "../src/resizable";
import { SPLIT_LIST_WIDTHS } from "../src/split-layout";

afterEach(cleanup);

describe("Resizable", () => {
  test("renders two panels split by a keyboard-reachable separator", () => {
    render(
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel>List</ResizablePanel>
        <ResizableHandle withHandle data-testid="handle" />
        <ResizablePanel>Detail</ResizablePanel>
      </ResizablePanelGroup>,
    );
    expect(screen.getByText("List")).toBeTruthy();
    expect(screen.getByText("Detail")).toBeTruthy();
    const handle = screen.getByRole("separator");
    expect(handle.getAttribute("data-slot")).toBe("resizable-handle");
    expect(handle.querySelector("svg")).not.toBeNull();
  });

  test("a handle without withHandle renders no grip", () => {
    render(
      <ResizablePanelGroup orientation="vertical">
        <ResizablePanel>Top</ResizablePanel>
        <ResizableHandle />
        <ResizablePanel>Bottom</ResizablePanel>
      </ResizablePanelGroup>,
    );
    expect(screen.getByRole("separator").querySelector("svg")).toBeNull();
  });
});

function splitPanes(container: HTMLElement) {
  const list = container.querySelector(
    "[data-slot=resizable-split-layout-list]",
  ) as HTMLElement;
  const detail = container.querySelector(
    "[data-slot=resizable-split-layout-detail]",
  ) as HTMLElement;
  return { list, detail };
}

describe("ResizableSplitLayout", () => {
  test("renders the list and detail panes split by a separator without a grip", () => {
    const { container } = render(
      <ResizableSplitLayout list="the list" detail="the detail" />,
    );
    const root = container.querySelector(
      "[data-slot=resizable-split-layout]",
    ) as HTMLElement;
    expect(root.className).toContain("flex-1");
    expect(root.className).toContain("min-h-0");
    const { list, detail } = splitPanes(container);
    expect(list.textContent).toBe("the list");
    expect(detail.textContent).toBe("the detail");
    expect(screen.getByRole("separator").querySelector("svg")).toBeNull();
    expect(container.innerHTML).not.toContain("vh");
  });

  test("defaults to the md list width, a one-third split", () => {
    const { container } = render(<ResizableSplitLayout list="l" detail="d" />);
    const { list, detail } = splitPanes(container);
    expect(list.style.flexGrow).toBe("33");
    expect(detail.style.flexGrow).toBe("67");
  });

  test("each listWidth maps to the SplitLayout width as a percentage", () => {
    expect(RESIZABLE_SPLIT_LIST_PERCENT).toEqual({ sm: 25, md: 33, lg: 50 });
    for (const listWidth of SPLIT_LIST_WIDTHS) {
      const { container } = render(
        <ResizableSplitLayout list="l" detail="d" listWidth={listWidth} />,
      );
      expect(splitPanes(container).list.style.flexGrow).toBe(
        String(RESIZABLE_SPLIT_LIST_PERCENT[listWidth]),
      );
      cleanup();
    }
  });

  test("withHandle renders the grip on the separator", () => {
    render(<ResizableSplitLayout list="l" detail="d" withHandle />);
    expect(screen.getByRole("separator").querySelector("svg")).not.toBeNull();
  });

  test("two instances on one page get distinct panel ids", () => {
    const { container } = render(
      <>
        <ResizableSplitLayout list="a" detail="b" />
        <ResizableSplitLayout list="c" detail="d" />
      </>,
    );
    const ids = Array.from(container.querySelectorAll("[data-panel]")).map(
      (panel) => panel.id,
    );
    expect(new Set(ids).size).toBe(4);
  });

  test("the separator reports the list pane it resizes", () => {
    const { container } = render(<ResizableSplitLayout list="l" detail="d" />);
    const { list } = splitPanes(container);
    const separator = screen.getByRole("separator");
    expect(separator.getAttribute("aria-controls")).toBe(list.id);
    expect(separator.getAttribute("aria-valuenow")).toBe("33");
  });

  test("listDefaultPercent overrides the listWidth-derived split", () => {
    const { container } = render(
      <ResizableSplitLayout
        list="l"
        detail="d"
        listWidth="sm"
        listDefaultPercent={40}
      />,
    );
    const { list, detail } = splitPanes(container);
    expect(list.style.flexGrow).toBe("40");
    expect(detail.style.flexGrow).toBe("60");
  });

  test("orientation=vertical stacks the panes and turns the separator", () => {
    const { container } = render(
      <ResizableSplitLayout list="l" detail="d" orientation="vertical" />,
    );
    const root = container.querySelector(
      "[data-slot=resizable-split-layout]",
    ) as HTMLElement;
    expect(root.style.flexDirection).toBe("column");
    expect(screen.getByRole("separator").getAttribute("aria-orientation")).toBe(
      "horizontal",
    );
  });

  test("listClassName and detailClassName reach the pane content", () => {
    render(
      <ResizableSplitLayout
        list="l"
        detail="d"
        listClassName="bg-muted"
        detailClassName="p-4"
      />,
    );
    expect(screen.getByText("l").className).toContain("bg-muted");
    expect(screen.getByText("d").className).toContain("p-4");
  });
});
