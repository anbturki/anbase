import { afterEach, describe, expect, test } from "bun:test";
import { CONTROL_SQUARE_CLASSES } from "@anbase/ui";
import { cleanup, render, screen } from "@testing-library/react";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "../src/input-otp";

afterEach(cleanup);

function renderCode(size?: "sm" | "lg") {
  return render(
    <InputOTP maxLength={4} aria-label="Code">
      <InputOTPGroup>
        <InputOTPSlot index={0} size={size} data-testid="slot" />
        <InputOTPSlot index={1} size={size} />
      </InputOTPGroup>
      <InputOTPSeparator data-testid="separator" />
      <InputOTPGroup>
        <InputOTPSlot index={2} size={size} />
        <InputOTPSlot index={3} size={size} />
      </InputOTPGroup>
    </InputOTP>,
  );
}

describe("InputOTP", () => {
  test("renders one input and a slot per index at the md control size", () => {
    renderCode();
    expect(screen.getByLabelText("Code").tagName).toBe("INPUT");
    expect(screen.getByTestId("slot").className).toInclude(
      CONTROL_SQUARE_CLASSES.md,
    );
  });

  test("a slot takes the shared control size scale", () => {
    renderCode("lg");
    expect(screen.getByTestId("slot").className).toInclude(
      CONTROL_SQUARE_CLASSES.lg,
    );
  });

  test("the separator is decorative, so it carries no separator role", () => {
    renderCode();
    const separator = screen.getByTestId("separator");
    expect(separator.getAttribute("aria-hidden")).toBe("true");
    expect(separator.getAttribute("role")).toBeNull();
  });
});
