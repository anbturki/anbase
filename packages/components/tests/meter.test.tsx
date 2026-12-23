import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Meter } from "../src/meter";

afterEach(cleanup);

describe("Meter", () => {
  test("renders the label and value", () => {
    render(<Meter label="GPT-4" fraction={0.5} value="$12.40" />);
    expect(screen.getByText("GPT-4")).toBeTruthy();
    expect(screen.getByText("$12.40")).toBeTruthy();
  });

  test("sets the fill width from fraction", () => {
    const { container } = render(
      <Meter label="GPT-4" fraction={0.25} value="25%" />,
    );
    const fill = container.querySelector("[style*='width']");
    expect(fill?.getAttribute("style")).toContain("width: 25%");
  });

  test("clamps fraction above 1 to 100%", () => {
    const { container } = render(
      <Meter label="GPT-4" fraction={1.5} value="over" />,
    );
    const fill = container.querySelector("[style*='width']");
    expect(fill?.getAttribute("style")).toContain("width: 100%");
  });

  test("clamps a negative fraction to 0%", () => {
    const { container } = render(
      <Meter label="GPT-4" fraction={-0.5} value="under" />,
    );
    const fill = container.querySelector("[style*='width']");
    expect(fill?.getAttribute("style")).toContain("width: 0%");
  });

  test("applies a custom color override", () => {
    const { container } = render(
      <Meter label="GPT-4" fraction={0.5} value="50%" color="#ff0000" />,
    );
    const fill = container.querySelector("[style*='width']");
    expect(fill?.getAttribute("style")).toContain("background-color: #ff0000");
  });
});
