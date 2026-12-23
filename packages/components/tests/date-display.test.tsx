import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { DateDisplay } from "../src/date-display";

afterEach(cleanup);

describe("DateDisplay", () => {
  test("renders a relative time for a valid date", () => {
    render(<DateDisplay date={new Date(Date.now() - 5 * 60 * 1000)} />);
    expect(screen.getByText("5 minutes ago")).toBeTruthy();
  });

  test("accepts an ISO string", () => {
    render(
      <DateDisplay
        date={new Date(Date.now() - 60 * 60 * 1000).toISOString()}
      />,
    );
    expect(screen.getByText("1 hour ago")).toBeTruthy();
  });

  test("shows the fallback for a null/undefined date", () => {
    render(<DateDisplay date={null} fallback="Never" />);
    expect(screen.getByText("Never")).toBeTruthy();
  });

  test("shows the fallback for an unparsable string instead of throwing", () => {
    render(<DateDisplay date="not-a-date" fallback="Unknown" />);
    expect(screen.getByText("Unknown")).toBeTruthy();
  });
});
