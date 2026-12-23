import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Label } from "../src/label";

afterEach(cleanup);

describe("Label", () => {
  test("renders text and dims when its peer is disabled", () => {
    render(<Label htmlFor="field">Email</Label>);
    const label = screen.getByText("Email");
    expect(label.tagName).toBe("LABEL");
    expect(label.className).toInclude(
      "peer-disabled:opacity-(--disabled-opacity)",
    );
  });
});
