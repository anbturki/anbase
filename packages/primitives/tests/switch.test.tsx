import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { SwitchRoot, SwitchThumb } from "../src/index";

afterEach(cleanup);

describe("Switch primitives", () => {
  test("renders with the switch role and forwards a ref", () => {
    const ref = createRef<HTMLButtonElement>();
    const { getByRole } = render(
      <SwitchRoot ref={ref} defaultChecked>
        <SwitchThumb />
      </SwitchRoot>,
    );

    const switchEl = getByRole("switch");
    expect(switchEl === ref.current).toBe(true);
    expect(switchEl.getAttribute("data-state")).toBe("checked");
  });

  test("reflects an unchecked default state", () => {
    const { getByRole } = render(<SwitchRoot />);

    expect(getByRole("switch").getAttribute("data-state")).toBe("unchecked");
  });
});
