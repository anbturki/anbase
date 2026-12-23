import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { ToggleGroup, ToggleGroupItem } from "../src/toggle-group";

afterEach(cleanup);

describe("ToggleGroup", () => {
  test("defaultValue checks the matching item, variant/size propagate", () => {
    render(
      <ToggleGroup type="single" defaultValue="bold" variant="outline">
        <ToggleGroupItem value="bold" aria-label="bold">
          B
        </ToggleGroupItem>
        <ToggleGroupItem value="italic" aria-label="italic">
          I
        </ToggleGroupItem>
      </ToggleGroup>,
    );
    const bold = screen.getByRole("radio", { name: "bold" });
    expect(bold.getAttribute("data-state")).toBe("on");
    expect(bold.className).toInclude("border-input");
  });
});
