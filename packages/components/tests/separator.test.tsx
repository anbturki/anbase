import { afterEach, describe, expect, test } from "bun:test";
import { SEPARATOR_THICKNESS_CLASSES } from "@anbase/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { Separator } from "../src/separator";

afterEach(cleanup);

describe("Separator", () => {
  test("horizontal is the default orientation", () => {
    render(<Separator data-testid="separator" />);
    const separator = screen.getByTestId("separator");
    expect(separator.className).toInclude(
      SEPARATOR_THICKNESS_CLASSES.horizontal,
    );
    expect(separator.className).toInclude("w-full");
  });

  test("vertical renders the exact expected classes", () => {
    render(<Separator data-testid="separator" orientation="vertical" />);
    const separator = screen.getByTestId("separator");
    expect(separator.className).toInclude("h-full");
    expect(separator.className).toInclude(SEPARATOR_THICKNESS_CLASSES.vertical);
  });
});
