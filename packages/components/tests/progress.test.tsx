import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Progress } from "../src/progress";

afterEach(cleanup);

describe("Progress", () => {
  test("translates the indicator by the remaining percentage", () => {
    const { container } = render(<Progress value={30} />);
    const indicator = container.querySelector(
      '[class*="bg-primary"]',
    ) as HTMLElement;
    expect(indicator.style.transform).toBe("translateX(-70%)");
  });

  test("defaults value to 0", () => {
    const { container } = render(<Progress />);
    const indicator = container.querySelector(
      '[class*="bg-primary"]',
    ) as HTMLElement;
    expect(indicator.style.transform).toBe("translateX(-100%)");
  });
});
