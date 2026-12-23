import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import {
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from "../src/index";

afterEach(cleanup);

describe("Tooltip primitives", () => {
  test("renders the trigger inside a provider, and the content when open", () => {
    const { getByText } = render(
      <TooltipProvider>
        <TooltipRoot defaultOpen>
          <TooltipTrigger>Hover me</TooltipTrigger>
          <TooltipPortal>
            <TooltipContent>Tip text</TooltipContent>
          </TooltipPortal>
        </TooltipRoot>
      </TooltipProvider>,
    );

    expect(getByText("Hover me")).toBeTruthy();
    expect(getByText("Tip text")).toBeTruthy();
  });
});
