import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Filter } from "lucide-react";
import { useState } from "react";
import { FilterTrigger } from "../src/filter-trigger";
import { Popover, PopoverContent, PopoverTrigger } from "../src/popover";

afterEach(cleanup);

describe("FilterTrigger", () => {
  test("renders an outline sm button with a chevron by default", () => {
    render(<FilterTrigger open={false} value="All" />);
    const button = screen.getByRole("button", { name: "All" });
    expect(button.getAttribute("type")).toBe("button");
    expect([...button.classList]).toContain("border-(--button-outline-border)");
    expect(button.querySelector("svg")).toBeTruthy();
  });

  test("reflects the open state in data-state and aria-expanded", () => {
    const { rerender } = render(<FilterTrigger open={false} value="All" />);
    const button = screen.getByRole("button");
    expect(button.getAttribute("data-state")).toBe("closed");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    rerender(<FilterTrigger open value="All" />);
    expect(button.getAttribute("data-state")).toBe("open");
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });

  test("renders key label, dot, value, and meta in order", () => {
    const { container } = render(
      <FilterTrigger
        open={false}
        keyLabel="Status"
        dot="var(--success)"
        value="Succeeded"
        meta="5/7"
      />,
    );
    expect(
      screen.getByRole("button", { name: "Status Succeeded 5/7" }),
    ).toBeTruthy();
    const dot = container.querySelector("[style*='background']");
    expect(dot?.getAttribute("style")).toContain("var(--success)");
    expect([...(screen.getByText("Status").classList ?? [])]).toContain(
      "text-muted-foreground",
    );
  });

  test("renders a leading icon", () => {
    render(
      <FilterTrigger
        open={false}
        value="All"
        chevron={false}
        icon={<Filter data-testid="lead" />}
      />,
    );
    expect(screen.getByTestId("lead")).toBeTruthy();
  });

  test("chevron={false} drops the chevron", () => {
    const { container } = render(
      <FilterTrigger open={false} value="All" chevron={false} />,
    );
    expect(container.querySelector("svg")).toBeNull();
  });

  test("passes Button props through", () => {
    render(<FilterTrigger open={false} value="All" variant="ghost" disabled />);
    const button = screen.getByRole("button");
    expect(button.hasAttribute("disabled")).toBe(true);
    expect([...button.classList]).not.toContain("border-input");
  });

  test("works as a Radix trigger child via asChild", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <FilterTrigger open={open} keyLabel="Status" value="All" />
          </PopoverTrigger>
          <PopoverContent>Options</PopoverContent>
        </Popover>
      );
    }
    render(<Harness />);
    const button = screen.getByRole("button", { name: "Status All" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(button);
    expect(button.getAttribute("data-state")).toBe("open");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByText("Options")).toBeTruthy();
  });
});
