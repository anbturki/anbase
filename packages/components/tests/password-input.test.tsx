import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PasswordInput } from "../src/password-input";

afterEach(cleanup);

describe("PasswordInput", () => {
  test("obscures the value until the toggle is pressed", () => {
    render(<PasswordInput placeholder="secret" />);
    const input = screen.getByPlaceholderText("secret");
    expect(input.getAttribute("type")).toBe("password");

    fireEvent.click(screen.getByRole("button"));
    expect(input.getAttribute("type")).toBe("text");

    fireEvent.click(screen.getByRole("button"));
    expect(input.getAttribute("type")).toBe("password");
  });

  test("the toggle reports its state to assistive tech", () => {
    render(<PasswordInput placeholder="secret" />);
    const toggle = screen.getByRole("button");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });

  test("the toggle stays keyboard reachable", () => {
    // Not tabIndex={-1}: a keyboard user has no other way to reveal the value.
    render(<PasswordInput placeholder="secret" />);
    expect(screen.getByRole("button").getAttribute("tabindex")).toBeNull();
  });

  test("purpose=secret goes monospace and refuses autofill", () => {
    render(<PasswordInput placeholder="api key" purpose="secret" />);
    const input = screen.getByPlaceholderText("api key");
    expect(input.className).toInclude("font-mono");
    expect(input.getAttribute("autocomplete")).toBe("off");
  });

  test("purpose=password forwards autoComplete so managers can fill it", () => {
    render(
      <PasswordInput placeholder="password" autoComplete="current-password" />,
    );
    expect(
      screen.getByPlaceholderText("password").getAttribute("autocomplete"),
    ).toBe("current-password");
  });
});
