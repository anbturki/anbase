import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from "../src/index";

afterEach(cleanup);

describe("Popover primitives", () => {
  test("renders the portalled content when open", () => {
    const { getByText } = render(
      <PopoverRoot defaultOpen>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverPortal>
          <PopoverContent>Popover body</PopoverContent>
        </PopoverPortal>
      </PopoverRoot>,
    );

    expect(getByText("Open")).toBeTruthy();
    expect(getByText("Popover body")).toBeTruthy();
  });

  test("does not render the content when closed", () => {
    const { queryByText } = render(
      <PopoverRoot>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverPortal>
          <PopoverContent>Popover body</PopoverContent>
        </PopoverPortal>
      </PopoverRoot>,
    );

    expect(queryByText("Popover body")).toBe(null);
  });
});
