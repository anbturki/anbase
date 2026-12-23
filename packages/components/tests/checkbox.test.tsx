import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Checkbox } from "../src/checkbox";
import { CHECKBOX_SIZE_CLASSES } from "../src/lib/variants";

afterEach(cleanup);

describe("Checkbox", () => {
  test("md/lg is the default size/rounded combination", () => {
    render(<Checkbox aria-label="accept" />);
    const checkbox = screen.getByRole("checkbox", { name: "accept" });
    expect(checkbox.className).toInclude(CHECKBOX_SIZE_CLASSES.md);
    expect(checkbox.className).toInclude("rounded-lg");
  });

  test("sm/none renders the exact expected classes", () => {
    render(<Checkbox aria-label="accept" size="sm" rounded="none" />);
    const checkbox = screen.getByRole("checkbox", { name: "accept" });
    expect(checkbox.className).toInclude(CHECKBOX_SIZE_CLASSES.sm);
    expect(checkbox.className).toInclude("rounded-none");
  });

  test("reflects the checked state via data-state", () => {
    render(<Checkbox aria-label="accept" defaultChecked />);
    const checkbox = screen.getByRole("checkbox", { name: "accept" });
    expect(checkbox.getAttribute("data-state")).toBe("checked");
  });
});
