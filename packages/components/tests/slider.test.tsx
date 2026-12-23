import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Slider } from "../src/slider";

afterEach(cleanup);

describe("Slider", () => {
  test("renders a thumb with the default value", () => {
    render(<Slider defaultValue={[40]} thumbLabels="volume" />);
    const thumb = screen.getByRole("slider", { name: "volume" });
    expect(thumb.getAttribute("aria-valuenow")).toBe("40");
  });

  test("renders one thumb per value for a range slider", () => {
    render(<Slider defaultValue={[20, 80]} thumbLabels={["min", "max"]} />);
    expect(screen.getByRole("slider", { name: "min" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "max" })).toBeTruthy();
  });
});
