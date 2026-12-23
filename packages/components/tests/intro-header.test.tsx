import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { IntroHeader } from "../src/intro-header";

afterEach(cleanup);

describe("IntroHeader", () => {
  test("renders the eyebrow, an h1 title and the description", () => {
    render(
      <IntroHeader
        eyebrow="Step 1"
        title="Connect an agent"
        description="Pick a runtime to start."
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Connect an agent" }),
    ).toBeTruthy();
    expect(screen.getByText("Pick a runtime to start.")).toBeTruthy();
  });

  test("styles the eyebrow as mono uppercase primary text", () => {
    render(<IntroHeader eyebrow="Step 1" title="Connect an agent" />);
    const classes = [...screen.getByText("Step 1").classList];
    for (const token of [
      "font-mono",
      "uppercase",
      "text-xs",
      "tracking-widest",
      "text-primary-text",
    ]) {
      expect(classes).toContain(token);
    }
  });

  test("omits the description when not given", () => {
    const { container } = render(
      <IntroHeader eyebrow="Step 1" title="Connect an agent" />,
    );
    expect(container.querySelector("header")?.childElementCount).toBe(2);
  });

  test("titleAs picks the heading level", () => {
    render(
      <IntroHeader eyebrow="Step 1" title="Connect an agent" titleAs="h3" />,
    );
    expect(
      screen.getByRole("heading", { level: 3, name: "Connect an agent" }),
    ).toBeTruthy();
  });

  test("merges className onto the header", () => {
    const { container } = render(
      <IntroHeader
        eyebrow="Step 1"
        title="Connect an agent"
        className="mb-6"
      />,
    );
    expect(container.querySelector("header")?.classList.contains("mb-6")).toBe(
      true,
    );
  });
});
