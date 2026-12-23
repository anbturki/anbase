import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { SWITCH_TRACK_CLASSES } from "../src/lib/variants";
import { Switch } from "../src/switch";

afterEach(cleanup);

describe("Switch", () => {
  test("md is the default size", () => {
    render(<Switch aria-label="airplane mode" />);
    const control = screen.getByRole("switch", { name: "airplane mode" });
    expect(control.className).toInclude(SWITCH_TRACK_CLASSES.md);
  });

  test("sm renders the exact expected classes", () => {
    render(<Switch aria-label="airplane mode" size="sm" />);
    const control = screen.getByRole("switch", { name: "airplane mode" });
    expect(control.className).toInclude(SWITCH_TRACK_CLASSES.sm);
  });

  test("lg renders the exact expected classes", () => {
    render(<Switch aria-label="airplane mode" size="lg" />);
    const control = screen.getByRole("switch", { name: "airplane mode" });
    expect(control.className).toInclude(SWITCH_TRACK_CLASSES.lg);
  });
});
