import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ExpandableRow } from "../src/expandable-row";

afterEach(cleanup);

function Harness({ initial = false }: { initial?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <ExpandableRow open={open} onOpenChange={setOpen} header="Step one">
      details
    </ExpandableRow>
  );
}

describe("ExpandableRow", () => {
  test("closed: collapsed header, no panel, unrotated chevron", () => {
    render(<Harness />);
    const header = screen.getByRole("button", { name: "Step one" });
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(header.hasAttribute("aria-controls")).toBe(false);
    expect(screen.queryByText("details")).toBeNull();
    expect(header.querySelector("svg")?.getAttribute("class")).not.toContain(
      "rotate-90",
    );
  });

  test("clicking the header opens the panel it controls", () => {
    render(<Harness />);
    const header = screen.getByRole("button", { name: "Step one" });
    fireEvent.click(header);
    expect(header.getAttribute("aria-expanded")).toBe("true");
    const panelId = header.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    const panel = screen.getByText("details");
    expect(panel.id).toBe(panelId ?? "");
    expect(header.querySelector("svg")?.getAttribute("class")).toContain(
      "rotate-90",
    );
  });

  test("reports the next open state through onOpenChange", () => {
    const onOpenChange = mock((_open: boolean) => {});
    render(
      <ExpandableRow open onOpenChange={onOpenChange} header="Step one">
        details
      </ExpandableRow>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Step one" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("disabled drops the chevron and does not toggle", () => {
    const onOpenChange = mock((_open: boolean) => {});
    render(
      <ExpandableRow
        open={false}
        onOpenChange={onOpenChange}
        header="Step one"
        disabled
      >
        details
      </ExpandableRow>,
    );
    const header = screen.getByRole("button", { name: "Step one" });
    expect(header.hasAttribute("disabled")).toBe(true);
    expect(header.querySelector("svg")).toBeNull();
    fireEvent.click(header);
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
