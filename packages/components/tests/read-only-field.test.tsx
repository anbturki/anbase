import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { ReadOnlyField } from "../src/read-only-field";

afterEach(cleanup);

describe("ReadOnlyField", () => {
  test("renders the label and value", () => {
    render(<ReadOnlyField label="API key" value="sk_live_abc123" />);
    expect(screen.getByText("API key")).toBeTruthy();
    expect(screen.getByText("sk_live_abc123")).toBeTruthy();
  });

  test("applies monospace styling when mono is set", () => {
    render(<ReadOnlyField label="API key" value="sk_live_abc123" mono />);
    expect(screen.getByText("sk_live_abc123").className).toInclude("font-mono");
  });
});
