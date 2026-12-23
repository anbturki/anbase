import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from "../src/index";

afterEach(cleanup);

describe("Select primitives", () => {
  test("renders the trigger with its placeholder while closed", () => {
    const ref = createRef<HTMLButtonElement>();
    const { getByText, getByRole } = render(
      <SelectRoot>
        <SelectTrigger ref={ref}>
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectPortal>
          <SelectContent>
            <SelectViewport>
              <SelectItem value="one">
                <SelectItemText>One</SelectItemText>
                <SelectItemIndicator>x</SelectItemIndicator>
              </SelectItem>
            </SelectViewport>
          </SelectContent>
        </SelectPortal>
      </SelectRoot>,
    );

    expect(getByText("Pick one")).toBeTruthy();
    expect(getByRole("combobox") === ref.current).toBe(true);
  });
});
