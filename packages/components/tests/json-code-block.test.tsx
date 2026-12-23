import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { JsonCodeBlock } from "../src/json-code-block";
import { DEFAULT_JSON_MAX_HEIGHT } from "../src/json-code-block-options";

afterEach(cleanup);

const originalClipboard = navigator.clipboard;

afterEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: originalClipboard,
    configurable: true,
  });
});

function stubClipboard(): ReturnType<typeof mock> {
  const writeText = mock(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

const LONG = "abcdefghijklmnopqrstuvwxyz";
const REVEAL_NAME = /Show full value/;

describe("JsonCodeBlock", () => {
  test("renders one row per line of pretty-printed JSON", () => {
    const { container } = render(<JsonCodeBlock value={{ a: 1 }} />);
    // { / "a": 1 / }
    const grid = container.querySelector(".grid");
    const lineNumbers = Array.from(grid?.children ?? [])
      .filter((el) => el.className.includes("select-none"))
      .map((el) => el.textContent);
    expect(lineNumbers).toEqual(["1", "2", "3"]);
  });

  test("renders the full pretty-printed text somewhere in the tree", () => {
    const { container } = render(<JsonCodeBlock value={{ a: 1 }} />);
    expect(container.textContent).toContain('"a"');
    expect(container.textContent).toContain("1");
  });

  test("renders null for a null/undefined value instead of throwing", () => {
    const { container } = render(<JsonCodeBlock value={null} />);
    expect(container.textContent).toContain("null");
  });

  test("collapsing a line hides the rows it contains and shows an ellipsis", () => {
    const { container } = render(<JsonCodeBlock value={{ a: { b: 1 } }} />);
    // Lines: 1:{ 2:"a": { 3:"b": 1 4:} 5:}
    const collapseBtn = screen.getByRole("button", { name: "Collapse line 2" });

    fireEvent.click(collapseBtn);

    expect(container.textContent).not.toContain('"b"');
    expect(container.textContent).toContain("…");
    expect(screen.getByRole("button", { name: "Expand line 2" })).toBeTruthy();
  });

  test("provides a copy button for the full JSON text", () => {
    render(<JsonCodeBlock value={{ a: 1 }} />);
    expect(screen.getByRole("button", { name: "Copy JSON" })).toBeTruthy();
  });
});

describe("JsonCodeBlock defaults", () => {
  test("wraps lines and never shortens a value", () => {
    const { container } = render(<JsonCodeBlock value={{ long: LONG }} />);
    const grid = container.querySelector(".grid");
    expect(grid?.className).toBe("grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5");
    expect(container.querySelectorAll(".whitespace-pre-wrap").length).toBe(3);
    expect(container.textContent).toContain(`"${LONG}"`);
    expect(screen.queryByRole("button", { name: REVEAL_NAME })).toBeNull();
  });
});

describe("JsonCodeBlock overflow", () => {
  test("scroll keeps lines whole and sizes the grid to its content", () => {
    const { container } = render(
      <JsonCodeBlock value={{ long: LONG }} overflow="scroll" />,
    );
    const grid = container.querySelector(".grid");
    expect(grid?.className).toContain("w-max");
    expect(grid?.className).toContain("min-w-full");
    expect(container.querySelectorAll(".whitespace-pre").length).toBe(3);
    expect(container.querySelector(".whitespace-pre-wrap")).toBeNull();
  });
});

describe("JsonCodeBlock truncate", () => {
  test("maxLength shortens a longer string and leaves shorter ones whole", () => {
    const { container } = render(
      <JsonCodeBlock
        value={{ long: LONG, short: "abc", n: 1234567890123 }}
        truncate={{ maxLength: 5 }}
      />,
    );
    expect(container.textContent).toContain('"abcde…"');
    expect(container.textContent).not.toContain(LONG);
    expect(container.textContent).toContain('"abc"');
    expect(container.textContent).toContain("1234567890123");
  });

  test("maxLength counts characters, not UTF-16 units", () => {
    const { container } = render(
      <JsonCodeBlock value={{ e: "😀😀😀" }} truncate={{ maxLength: 2 }} />,
    );
    expect(container.textContent).toContain('"😀😀…"');
  });

  test("maxLines keeps the first lines of a multi-line string", () => {
    const { container } = render(
      <JsonCodeBlock
        value={{ text: "one\ntwo\nthree" }}
        truncate={{ maxLines: 2 }}
      />,
    );
    expect(container.textContent).toContain('"one\\ntwo…"');
    expect(container.textContent).not.toContain("three");
  });

  test("paths shortens only the named keys", () => {
    const { container } = render(
      <JsonCodeBlock
        value={{ final: LONG, other: LONG }}
        truncate={{ maxLength: 3, paths: ["final"] }}
      />,
    );
    expect(container.textContent).toContain('"abc…"');
    expect(container.textContent).toContain(`"${LONG}"`);
  });

  test("a * in a path matches any one key or array index", () => {
    const { container } = render(
      <JsonCodeBlock
        value={{
          messages: [
            { role: LONG, content: LONG },
            { role: "user", content: `${LONG}!` },
          ],
          content: LONG,
        }}
        truncate={{ maxLength: 3, paths: ["messages.*.content"] }}
      />,
    );
    expect(container.textContent?.match(/"abc…"/g)?.length).toBe(2);
    expect(
      container.textContent?.match(new RegExp(`"${LONG}"`, "g"))?.length,
    ).toBe(2);
  });

  test("the ellipsis indicator draws no icon", () => {
    const { container } = render(
      <JsonCodeBlock value={{ long: LONG }} truncate={{ maxLength: 3 }} />,
    );
    expect(container.querySelector(".grid svg")).toBeNull();
  });

  test("the icon indicator draws an info icon instead of an ellipsis", () => {
    const { container } = render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3, indicator: "icon" }}
      />,
    );
    expect(container.textContent).toContain('"abc"');
    expect(container.textContent).not.toContain("abc…");
    const icon = container.querySelector(".grid svg");
    expect(icon?.closest("[aria-hidden='true']")).toBeTruthy();
  });

  test("the both indicator draws the ellipsis and the icon", () => {
    const { container } = render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3, indicator: "both" }}
      />,
    );
    expect(container.textContent).toContain('"abc…"');
    expect(container.querySelector(".grid svg")).toBeTruthy();
  });

  test("a custom icon replaces the info icon", () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{
          maxLength: 3,
          indicator: "icon",
          icon: <span data-testid="custom-icon" />,
        }}
      />,
    );
    expect(screen.getByTestId("custom-icon")).toBeTruthy();
  });

  test("the block copy button copies the whole untruncated payload", async () => {
    const writeText = stubClipboard();
    const value = { long: LONG };
    render(<JsonCodeBlock value={value} truncate={{ maxLength: 3 }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy JSON" }));
    });
    expect(writeText).toHaveBeenCalledWith(JSON.stringify(value, null, 2));
  });
});

describe("JsonCodeBlock reveal", () => {
  test("hover tooltip opens on keyboard focus with the full value and no copy button", async () => {
    render(
      <JsonCodeBlock value={{ long: LONG }} truncate={{ maxLength: 3 }} />,
    );
    const trigger = screen.getByRole("button", { name: REVEAL_NAME });
    expect(trigger.textContent).toContain("abc…");
    fireEvent.focus(trigger);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip.textContent).toBe(LONG);
    expect(screen.queryByRole("button", { name: "Copy value" })).toBeNull();
  });

  test("hover tooltip opens on pointer hover", async () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ delay: 0 }}
      />,
    );
    fireEvent.pointerMove(screen.getByRole("button", { name: REVEAL_NAME }), {
      pointerType: "mouse",
    });
    expect((await screen.findByRole("tooltip")).textContent).toBe(LONG);
  });

  test("hover popover peeks on focus without taking focus", async () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ surface: "popover" }}
      />,
    );
    const trigger = screen.getByRole("button", { name: REVEAL_NAME });
    act(() => trigger.focus());
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(LONG);
    expect(document.activeElement).toBe(trigger);
  });

  // Enter and Space on a native button dispatch click; happy-dom does not
  // synthesise that activation, so the test dispatches the click they produce.
  test("hover popover: a key press on the focused trigger moves focus to the copy button, Escape returns it", async () => {
    const writeText = stubClipboard();
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ surface: "popover" }}
      />,
    );
    const trigger = screen.getByRole("button", { name: REVEAL_NAME });
    act(() => trigger.focus());
    fireEvent.click(trigger);

    const copy = await screen.findByRole("button", { name: "Copy value" });
    await waitFor(() => expect(document.activeElement).toBe(copy));
    expect(copy.getAttribute("tabindex")).not.toBe("-1");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      fireEvent.click(copy);
    });
    expect(writeText).toHaveBeenCalledWith(LONG);

    fireEvent.keyDown(copy, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);

    act(() => trigger.blur());
    act(() => trigger.focus());
    expect((await screen.findByRole("dialog")).textContent).toContain(LONG);
    expect(document.activeElement).toBe(trigger);
  });

  test("hover popover opens on pointer hover and closes after the pointer leaves", async () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ surface: "popover", delay: 0, closeDelay: 0 }}
      />,
    );
    const trigger = screen.getByRole("button", { name: REVEAL_NAME });
    fireEvent.pointerEnter(trigger, { pointerType: "mouse" });
    expect((await screen.findByRole("dialog")).textContent).toContain(LONG);
    expect(document.activeElement).not.toBe(trigger);
    fireEvent.pointerLeave(trigger, { pointerType: "mouse" });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("click opens a popover on click, Escape closes it", async () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ trigger: "click", surface: "popover" }}
      />,
    );
    const trigger = screen.getByRole("button", { name: REVEAL_NAME });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(LONG);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("click with the tooltip surface opens a compact toggletip", async () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ trigger: "click", className: "custom-surface" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: REVEAL_NAME }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.className).toContain("max-w-sm");
    expect(dialog.className).toContain("custom-surface");
  });

  test("none shortens the value with no control to reveal it", () => {
    const { container } = render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3, indicator: "both" }}
        reveal={{ trigger: "none" }}
      />,
    );
    expect(container.textContent).toContain('"abc…"');
    expect(screen.queryByRole("button", { name: REVEAL_NAME })).toBeNull();
  });

  test("inline expands in place, moves focus, and collapses back", () => {
    const { container } = render(
      <JsonCodeBlock
        value={{ long: LONG, other: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ surface: "inline" }}
      />,
    );
    const [first] = screen.getAllByRole("button", { name: REVEAL_NAME });
    expect(first?.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(first as HTMLElement);

    const collapse = screen.getByRole("button", { name: "Show less" });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(collapse);
    expect(container.textContent).toContain(`"${LONG}"`);
    expect(screen.getAllByRole("button", { name: REVEAL_NAME }).length).toBe(1);
    expect(screen.getByRole("button", { name: "Copy value" })).toBeTruthy();

    fireEvent.click(collapse);
    expect(screen.getAllByRole("button", { name: REVEAL_NAME }).length).toBe(2);
    expect(document.activeElement?.getAttribute("aria-expanded")).toBe("false");
  });

  test("copyValue false drops the value copy button", async () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ trigger: "click", surface: "popover", copyValue: false }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: REVEAL_NAME }));
    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "Copy value" })).toBeNull();
  });

  test("renderValue draws the full value and receives its path", async () => {
    const renderValue = mock((value: string, path: string) => (
      <em>{`${path}=${value.length}`}</em>
    ));
    render(
      <JsonCodeBlock
        value={{ messages: [{ content: LONG }] }}
        truncate={{ maxLength: 3 }}
        reveal={{ trigger: "click", surface: "popover", renderValue }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: REVEAL_NAME }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(`messages.0.content=${LONG.length}`);
  });

  test("maxHeight bounds the revealed value", async () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        reveal={{ trigger: "click", maxHeight: "7rem" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: REVEAL_NAME }));
    const value = await screen.findByText(LONG);
    expect(value.style.maxHeight).toBe("7rem");
  });
});

describe("JsonCodeBlock labels", () => {
  test("default line and footer text is unchanged", () => {
    const value = Array.from({ length: 2005 }, (_, i) => i);
    const { container } = render(<JsonCodeBlock value={value} />);
    expect(
      screen.getByRole("button", { name: "Collapse line 1" }),
    ).toBeTruthy();
    expect(container.textContent).toContain(
      "7 more lines - use copy to take the whole payload",
    );
  });

  test("line and footer labels can be replaced", () => {
    const value = Array.from({ length: 2005 }, (_, i) => i);
    const { container } = render(
      <JsonCodeBlock
        value={value}
        labels={{
          collapseLine: (n) => `Zuklappen ${n}`,
          expandLine: (n) => `Aufklappen ${n}`,
          moreLines: (n) => `${n} weitere`,
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Zuklappen 1" }));
    expect(screen.getByRole("button", { name: "Aufklappen 1" })).toBeTruthy();
    expect(container.textContent).toContain("7 weitere");
  });

  test("copied falls back to the copy button's own default", async () => {
    stubClipboard();
    render(<JsonCodeBlock value={{ a: 1 }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy JSON" }));
    });
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  test("each label can be replaced", () => {
    render(
      <JsonCodeBlock
        value={{ long: LONG }}
        truncate={{ maxLength: 3 }}
        labels={{ copy: "Kopieren", reveal: "Alles zeigen" }}
      />,
    );
    expect(screen.getByRole("button", { name: "Kopieren" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Alles zeigen/ })).toBeTruthy();
  });
});

describe("JsonCodeBlock sizing and escape hatches", () => {
  const scroller = (container: HTMLElement) =>
    container.querySelector<HTMLElement>(".overflow-auto");

  test("defaults keep the original root and scroller markup", () => {
    const { container } = render(<JsonCodeBlock value={{ a: 1 }} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toBe(
      "relative rounded-lg border border-border bg-muted/30 font-mono text-xs",
    );
    expect(root.hasAttribute("style")).toBe(false);
    const element = scroller(container);
    expect(element?.className).toBe("max-h-[32rem] overflow-auto p-3");
    expect(element?.className).toContain(`max-h-[${DEFAULT_JSON_MAX_HEIGHT}]`);
    expect(element?.hasAttribute("style")).toBe(false);
  });

  test("maxHeight replaces the 32rem cap with an inline max-height", () => {
    const { container } = render(
      <JsonCodeBlock value={{ a: 1 }} maxHeight="12rem" />,
    );
    const element = scroller(container);
    expect(element?.style.maxHeight).toBe("12rem");
    expect(element?.className).not.toContain("max-h-[32rem]");
    expect(element?.className).toContain("min-h-0 flex-1");
  });

  test('maxHeight="none" lifts the cap so a flex column root can size it', () => {
    const { container } = render(
      <JsonCodeBlock
        value={{ a: 1 }}
        maxHeight="none"
        className="flex min-h-0 flex-1 flex-col"
      />,
    );
    expect(scroller(container)?.style.maxHeight).toBe("none");
    expect(container.firstElementChild?.className).toContain(
      "flex min-h-0 flex-1 flex-col",
    );
  });

  test("remaining props reach the root and className merges", () => {
    const onClick = mock(() => {});
    const { container } = render(
      <JsonCodeBlock
        value={{ a: 1 }}
        id="payload"
        data-testid="json"
        role="region"
        aria-label="Payload"
        onClick={onClick}
        className="my-class"
      />,
    );
    const root = screen.getByRole("region", { name: "Payload" });
    expect(root).toBe(container.firstElementChild as HTMLElement);
    expect(root.dataset.testid).toBe("json");
    expect(root.id).toBe("payload");
    expect(root.className).toContain("rounded-lg border border-border");
    expect(root.className).toContain("my-class");
    fireEvent.click(root);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test("fill={false} keeps a maxHeight cap without filling", () => {
    const { container } = render(
      <JsonCodeBlock value={{ a: 1 }} maxHeight="12rem" fill={false} />,
    );
    const element = scroller(container);
    expect(element?.style.maxHeight).toBe("12rem");
    expect(element?.className).toBe("overflow-auto p-3");
  });

  test("fill without maxHeight fills and keeps the 32rem cap", () => {
    const { container } = render(<JsonCodeBlock value={{ a: 1 }} fill />);
    const element = scroller(container);
    expect(element?.className).toBe(
      "max-h-[32rem] min-h-0 flex-1 overflow-auto p-3",
    );
    expect(element?.hasAttribute("style")).toBe(false);
  });

  test("maxHeight alone still fills, as before fill existed", () => {
    const { container } = render(
      <JsonCodeBlock value={{ a: 1 }} maxHeight="12rem" />,
    );
    expect(scroller(container)?.className).toBe(
      "min-h-0 flex-1 overflow-auto p-3",
    );
  });

  test("rounded replaces the root radius", () => {
    const { container } = render(
      <JsonCodeBlock value={{ a: 1 }} rounded="none" />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toBe(
      "relative rounded-none border border-border bg-muted/30 font-mono text-xs",
    );
  });

  test("scrollerClassName merges onto the scroller and wins over its padding", () => {
    const { container } = render(
      <JsonCodeBlock value={{ a: 1 }} scrollerClassName="p-0 scroll-smooth" />,
    );
    expect(scroller(container)?.className).toBe(
      "max-h-[32rem] overflow-auto p-0 scroll-smooth",
    );
  });

  test("footerClassName merges onto the footer; the default footer is unchanged", () => {
    const value = Array.from({ length: 5 }, (_, i) => i);
    const footerOf = (container: HTMLElement) =>
      container.querySelector<HTMLElement>(".border-t");
    const plain = render(<JsonCodeBlock value={value} maxRenderedLines={2} />);
    expect(footerOf(plain.container)?.className).toBe(
      "border-border border-t px-3 py-2 text-muted-foreground",
    );
    plain.unmount();
    const { container } = render(
      <JsonCodeBlock
        value={value}
        maxRenderedLines={2}
        footerClassName="px-0 italic"
      />,
    );
    expect(footerOf(container)?.className).toBe(
      "border-border border-t py-2 text-muted-foreground px-0 italic",
    );
  });

  test("copyButtonClassName merges onto the copy button; the default is unchanged", () => {
    const copyButton = () => screen.getByRole("button", { name: "Copy JSON" });
    const plain = render(<JsonCodeBlock value={{ a: 1 }} />);
    expect(copyButton().className).toContain("absolute top-2 right-2");
    plain.unmount();
    render(
      <JsonCodeBlock value={{ a: 1 }} copyButtonClassName="top-0 right-0" />,
    );
    const moved = copyButton().className;
    expect(moved).toContain("absolute top-0 right-0");
    expect(moved).not.toContain("top-2");
    expect(moved).not.toContain("right-2");
  });

  test("maxRenderedLines moves the cut and the footer count", () => {
    const value = Array.from({ length: 20 }, (_, i) => i);
    const { container } = render(
      <JsonCodeBlock value={value} maxRenderedLines={5} />,
    );
    const lineNumbers = Array.from(
      container.querySelectorAll(".grid > .select-none"),
    ).map((el) => el.textContent);
    expect(lineNumbers).toEqual(["1", "2", "3", "4", "5"]);
    expect(container.textContent).toContain(
      "17 more lines - use copy to take the whole payload",
    );
  });

  test("maxRenderedLines at or above the line count draws every row, no footer", () => {
    const value = Array.from({ length: 20 }, (_, i) => i);
    const { container } = render(
      <JsonCodeBlock value={value} maxRenderedLines={22} />,
    );
    expect(container.querySelectorAll(".grid > .select-none")).toHaveLength(22);
    expect(container.textContent).not.toContain("more lines");
  });

  describe("maxRenderedLines is clamped", () => {
    const value = Array.from({ length: 20 }, (_, i) => i);
    const drawn = (container: HTMLElement) =>
      container.querySelectorAll(".grid > .select-none").length;

    test("NaN falls back to the default cap", () => {
      const large = Array.from({ length: 2100 }, (_, i) => i);
      const { container } = render(
        <JsonCodeBlock value={large} maxRenderedLines={Number.NaN} />,
      );
      expect(drawn(container)).toBe(2000);
      expect(container.textContent).toContain(
        "102 more lines - use copy to take the whole payload",
      );
    });

    test("Infinity lifts the cap: every line of a large payload, no footer", () => {
      const large = Array.from({ length: 2100 }, (_, i) => i);
      const { container } = render(
        <JsonCodeBlock value={large} maxRenderedLines={Infinity} />,
      );
      expect(drawn(container)).toBe(2102);
      expect(container.textContent).not.toContain("more lines");
    });

    test("a negative value draws no rows and counts every line hidden", () => {
      const { container } = render(
        <JsonCodeBlock value={value} maxRenderedLines={-5} />,
      );
      expect(drawn(container)).toBe(0);
      expect(container.textContent).toContain(
        "22 more lines - use copy to take the whole payload",
      );
    });

    test("a fractional value is rounded down, footer included", () => {
      const { container } = render(
        <JsonCodeBlock value={value} maxRenderedLines={5.7} />,
      );
      expect(drawn(container)).toBe(5);
      expect(container.textContent).toContain(
        "17 more lines - use copy to take the whole payload",
      );
    });
  });
});
