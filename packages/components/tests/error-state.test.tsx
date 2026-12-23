import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { ErrorState } from "../src/error-state";

afterEach(cleanup);

describe("ErrorState", () => {
  test("renders the title", () => {
    render(<ErrorState title="Failed to load" />);
    expect(screen.getByText("Failed to load")).toBeTruthy();
  });

  test("prefers an explicit description over a derived error message", () => {
    render(
      <ErrorState
        title="Failed"
        description="Custom message"
        error={new Error("raw")}
      />,
    );
    expect(screen.getByText("Custom message")).toBeTruthy();
    expect(screen.queryByText("raw")).toBeNull();
  });

  test("derives the message from an Error instance", () => {
    render(<ErrorState title="Failed" error={new Error("network down")} />);
    expect(screen.getByText("network down")).toBeTruthy();
  });

  test("falls back to a generic message for a non-Error value", () => {
    render(<ErrorState title="Failed" error="just a string" />);
    expect(screen.getByText("Something went wrong.")).toBeTruthy();
  });

  test("falls back to a generic message when no error or description is given", () => {
    render(<ErrorState title="Failed" />);
    expect(screen.getByText("Something went wrong.")).toBeTruthy();
  });
});
