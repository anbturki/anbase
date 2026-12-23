import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { DurationDisplay } from "../src/duration-display";

afterEach(cleanup);

describe("DurationDisplay", () => {
  test("formats under a minute as seconds only", () => {
    render(<DurationDisplay seconds={42} />);
    expect(screen.getByText("42s")).toBeTruthy();
  });

  test("formats a minute and a half as minutes and seconds", () => {
    render(<DurationDisplay seconds={90} />);
    expect(screen.getByText("1m 30s")).toBeTruthy();
  });

  test("shows the fallback for null/undefined", () => {
    render(<DurationDisplay seconds={null} fallback="N/A" />);
    expect(screen.getByText("N/A")).toBeTruthy();
  });
});
