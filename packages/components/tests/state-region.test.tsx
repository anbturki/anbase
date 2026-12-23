import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { StateRegion } from "../src/state-region";

afterEach(cleanup);

describe("StateRegion", () => {
  test("claims leftover space and centres its children by default", () => {
    const { container } = render(
      <StateRegion>
        <p>Nothing here yet</p>
      </StateRegion>,
    );

    const region = container.firstElementChild as HTMLElement;
    expect(region.className).toInclude("flex-1");
    expect(region.className).toInclude("items-center");
    expect(region.className).toInclude("justify-center");

    const inner = region.firstElementChild as HTMLElement;
    expect(inner.className).toInclude("max-w-md");
    expect(inner.className).toInclude("px-4");
    expect(inner.className).toInclude("items-center");
    expect(inner.className).toInclude("text-center");
    expect(screen.getByText("Nothing here yet")).toBeTruthy();
  });

  test("maxWidth, padding and align are independently configurable", () => {
    const { container } = render(
      <StateRegion maxWidth="lg" padding="none" align="start">
        <p>content</p>
      </StateRegion>,
    );

    const inner = container.firstElementChild?.firstElementChild as HTMLElement;
    expect(inner.className).toInclude("max-w-lg");
    expect(inner.className).not.toInclude("px-4");
    expect(inner.className).not.toInclude("px-6");
    expect(inner.className).toInclude("items-start");
    expect(inner.className).toInclude("text-left");
  });

  test("holds arbitrary children without knowing what they are", () => {
    render(
      <StateRegion>
        <div role="status">Loading</div>
      </StateRegion>,
    );
    expect(screen.getByRole("status")).toBeTruthy();
  });

  test("className extends the outer region, not the inner box", () => {
    const { container } = render(
      <StateRegion className="bg-muted">
        <p>content</p>
      </StateRegion>,
    );
    const region = container.firstElementChild as HTMLElement;
    expect(region.className).toInclude("bg-muted");
  });
});
