import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { CheckboxIndicator, CheckboxRoot } from "../src/index";

afterEach(cleanup);

describe("Checkbox primitives", () => {
  test("renders with the checkbox role and forwards a ref", () => {
    const ref = createRef<HTMLButtonElement>();
    const { getByRole } = render(
      <CheckboxRoot ref={ref} defaultChecked>
        <CheckboxIndicator>x</CheckboxIndicator>
      </CheckboxRoot>,
    );

    const checkbox = getByRole("checkbox");
    expect(checkbox === ref.current).toBe(true);
    expect(checkbox.getAttribute("data-state")).toBe("checked");
  });

  test("reflects an unchecked default state", () => {
    const { getByRole } = render(<CheckboxRoot />);

    expect(getByRole("checkbox").getAttribute("data-state")).toBe("unchecked");
  });
});
