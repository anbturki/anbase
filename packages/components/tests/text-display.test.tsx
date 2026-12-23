import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Mail } from "lucide-react";
import { TextDisplay } from "../src/text-display";

afterEach(cleanup);

describe("TextDisplay", () => {
  test("renders text and subtext", () => {
    render(
      <TextDisplay icon={Mail} text="alice@example.com" subtext="Primary" />,
    );
    expect(screen.getByText("alice@example.com")).toBeTruthy();
    expect(screen.getByText("Primary")).toBeTruthy();
  });

  test("omits subtext when not given", () => {
    render(<TextDisplay icon={Mail} text="alice@example.com" />);
    expect(screen.queryByText("Primary")).toBeNull();
  });

  test("applies monospace styling when mono is set", () => {
    render(<TextDisplay icon={Mail} text="id-123" mono />);
    expect(screen.getByText("id-123").className).toInclude("font-mono");
  });
});
