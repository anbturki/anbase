import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { GroupProps, PanelProps } from "react-resizable-panels";
import * as ResizablePanels from "react-resizable-panels";

const panelCalls: PanelProps[] = [];
const groupCalls: GroupProps[] = [];
const RealPanel = ResizablePanels.Panel;
const RealGroup = ResizablePanels.Group;

// Size guards only resolve against a measured group, and happy-dom measures
// everything as 0, so the wiring is asserted at the library boundary instead.
mock.module("react-resizable-panels", () => ({
  ...ResizablePanels,
  Panel: (props: PanelProps) => {
    panelCalls.push(props);
    return <RealPanel {...props} />;
  },
  Group: (props: GroupProps) => {
    groupCalls.push(props);
    return <RealGroup {...props} />;
  },
}));

const { ResizableSplitLayout } = await import("../src/resizable");

afterEach(() => {
  cleanup();
  panelCalls.length = 0;
  groupCalls.length = 0;
});

function lastPanels() {
  const [list, detail] = panelCalls.slice(-2);
  return { list, detail };
}

describe("ResizableSplitLayout size guards", () => {
  test("defaults guard the list at 15% and the detail at 30%, with no max", () => {
    render(<ResizableSplitLayout list="l" detail="d" />);
    const { list, detail } = lastPanels();
    expect(list?.minSize).toBe("15%");
    expect(list?.maxSize).toBeUndefined();
    expect(detail?.minSize).toBe("30%");
    expect(detail?.maxSize).toBeUndefined();
  });

  test("every guard is overridable", () => {
    render(
      <ResizableSplitLayout
        list="l"
        detail="d"
        listMinSize="20%"
        listMaxSize={480}
        detailMinSize="25"
        detailMaxSize="80%"
      />,
    );
    const { list, detail } = lastPanels();
    expect(list?.minSize).toBe("20%");
    expect(list?.maxSize).toBe(480);
    expect(detail?.minSize).toBe("25");
    expect(detail?.maxSize).toBe("80%");
  });
});

describe("ResizableSplitLayout layout persistence", () => {
  test("defaults size the list from listWidth md with generated panel ids and no group id", () => {
    render(<ResizableSplitLayout list="l" detail="d" />);
    const group = groupCalls.at(-1);
    const { list, detail } = lastPanels();
    expect(group?.id).toBeUndefined();
    expect(group?.onLayoutChanged).toBeUndefined();
    expect(group?.defaultLayout).toEqual({
      [String(list?.id)]: 33,
      [String(detail?.id)]: 67,
    });
  });

  test("id names the group and keys the panels", () => {
    render(<ResizableSplitLayout id="inbox" list="l" detail="d" />);
    const { list, detail } = lastPanels();
    expect(groupCalls.at(-1)?.id).toBe("inbox");
    expect(list?.id).toBe("inbox-list");
    expect(detail?.id).toBe("inbox-detail");
  });

  test("defaultLayout and onLayoutChanged pass through to the group", () => {
    const saved = { "inbox-list": 40, "inbox-detail": 60 };
    const onLayoutChanged = () => {};
    render(
      <ResizableSplitLayout
        id="inbox"
        list="l"
        detail="d"
        listWidth="lg"
        defaultLayout={saved}
        onLayoutChanged={onLayoutChanged}
      />,
    );
    const group = groupCalls.at(-1);
    expect(group?.defaultLayout).toBe(saved);
    expect(group?.onLayoutChanged).toBe(onLayoutChanged);
  });

  test("handleClassName reaches the separator", () => {
    const { container } = render(
      <ResizableSplitLayout list="l" detail="d" handleClassName="bg-primary" />,
    );
    const handle = container.querySelector('[data-slot="resizable-handle"]');
    expect(handle?.className.split(" ")).toContain("bg-primary");
    expect(handle?.className.split(" ")).not.toContain("bg-border");
  });
});
