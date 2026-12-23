import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  type AlertVariant,
} from "../src/alert";

afterEach(cleanup);

describe("Alert", () => {
  test("default variant renders the alert role", () => {
    render(
      <Alert>
        <AlertTitle>Heads up</AlertTitle>
        <AlertDescription>Something happened.</AlertDescription>
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.className).toInclude("bg-background");
    expect(screen.getByText("Heads up")).toBeTruthy();
  });

  test.each(["destructive", "success", "warning", "info"])(
    "%s variant renders the matching semantic color",
    (variant) => {
      render(<Alert variant={variant as AlertVariant}>Body</Alert>);
      const alert = screen.getByRole("alert");
      expect(alert.className).toInclude(`text-${variant}`);
    },
  );

  test("is inset and rounded by default", () => {
    render(<Alert>Body</Alert>);
    const alert = screen.getByRole("alert");
    expect(alert.className).toInclude("rounded-lg");
    expect(alert.className).not.toInclude("border-x-0");
  });

  test("bleed drops the radius and side borders", () => {
    render(
      <Alert bleed variant="warning">
        Body
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.className).toInclude("rounded-none");
    expect(alert.className).toInclude("border-x-0");
    expect(alert.className).not.toInclude("rounded-lg");
    expect(alert.className).toInclude("text-warning");
  });
});
