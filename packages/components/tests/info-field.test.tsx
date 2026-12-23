import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { InfoField } from "../src/info-field";

afterEach(cleanup);

describe("InfoField", () => {
  test("renders the label and value", () => {
    render(<InfoField label="Status" value="Active" />);
    expect(screen.getByText("Status")).toBeTruthy();
    expect(screen.getByText("Active")).toBeTruthy();
  });
});
