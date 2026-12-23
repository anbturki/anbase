import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SelectableRow } from "../src/selectable-row";

afterEach(cleanup);

describe("SelectableRow", () => {
  test("renders a full-width button with title, trailing, and meta", () => {
    render(
      <SelectableRow
        selected={false}
        onClick={() => {}}
        title="evt_123"
        trailing="2m ago"
        meta="200 OK"
      />,
    );
    const row = screen.getByRole("button");
    expect(row.getAttribute("type")).toBe("button");
    expect(row.className).toContain("w-full");
    expect(screen.getByText("evt_123")).toBeTruthy();
    expect(screen.getByText("2m ago")).toBeTruthy();
    expect(screen.getByText("200 OK")).toBeTruthy();
  });

  test("marks only the selected row as current", () => {
    render(
      <>
        <SelectableRow selected onClick={() => {}} title="A" />
        <SelectableRow selected={false} onClick={() => {}} title="B" />
      </>,
    );
    const [a, b] = screen.getAllByRole("button");
    expect(a?.getAttribute("aria-current")).toBe("true");
    expect(a?.getAttribute("data-selected")).toBe("true");
    expect(b?.hasAttribute("aria-current")).toBe(false);
    expect(b?.getAttribute("data-selected")).toBe("false");
    expect(a?.hasAttribute("aria-pressed")).toBe(false);
  });

  test("carries the left accent and an inset focus ring", () => {
    render(<SelectableRow selected onClick={() => {}} title="A" />);
    const row = screen.getByRole("button");
    expect(row.className).toContain("data-[selected=true]:border-l-primary");
    expect(row.className).toContain("focus-visible:ring-inset");
  });

  test("calls onClick", () => {
    const onClick = mock(() => {});
    render(<SelectableRow selected={false} onClick={onClick} title="A" />);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test("omits the trailing and meta wrappers when not given", () => {
    const { container } = render(
      <SelectableRow selected={false} onClick={() => {}} title="A" />,
    );
    const button = container.querySelector("button");
    expect(button?.children.length).toBe(1);
    expect(button?.firstElementChild?.children.length).toBe(1);
  });
});
